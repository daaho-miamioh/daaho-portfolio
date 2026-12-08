/**
 * Apply a reviewed correction plan to items, subjects and genres, and log every change.
 *
 *   PLAN=plan.json LOG=log.json pnpm apply:corrections               # local database
 *   PLAN=plan.json LOG=log.json pnpm apply:corrections:production    # the live site
 *   DRY_RUN=1 PLAN=plan.json pnpm apply:corrections                   # report only
 *
 * The plan comes from the metadata pipeline's MAP audit (scripts/map_audit.py there, D-020):
 *   items:    [{ itemId, set: { title | description | archival.<field>: value }, rules }]
 *   subjects: [{ from, to }]  rename a term; if `to` already exists, move every item to it and
 *                             delete `from`
 *   genres:   [{ itemId, add }] add an AAT genre, creating the term (with its AAT URI) if needed
 *   people:   [{ itemId, replace, with, role? }] point an item's link from one person record to
 *             another (both by exact name), e.g. a letter catalogued with the wrong sender
 *   unlink:   [{ itemId, person }] take a person off an item, e.g. a second record for someone the
 *             item already links under the right name; the record itself is kept
 *   aliases:  [{ person, add }] add a spelling found in a document to a person record
 *   rename:   [{ person, to }] correct a person record whose name was misread when it was made
 *             (the slug follows); skipped if a record named `to` already exists: use `people`
 *   dropAliases: [{ person, remove }] take a misreading off a person record's spellings
 *   deletePeople: [{ person }] delete a record made from a misreading, once `people` has moved
 *             every item to the right record; skipped while any item, published or draft, links it
 *
 * Every write keeps the item's status: a published item stays published, a draft stays a draft.
 * Review checks are left as they are, since these corrections change form, not substance. The
 * site's activity log records each save; LOG gets the before and after of every change too.
 */
import fs from 'node:fs'
import path from 'node:path'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { slugify } from '@/lib/slug'
import type { Item } from '@/payload-types'

const PLAN = process.env.PLAN
const LOG = process.env.LOG
const DRY_RUN = !!process.env.DRY_RUN
const PIPELINE_DIR = path.resolve(process.env.PIPELINE_DIR ?? '../daaho-metadata-pipeline')

type Plan = {
  items?: { itemId: string; set: Record<string, string>; rules?: string[] }[]
  subjects?: { from: string; to: string }[]
  genres?: { itemId: string; add: string; rule?: string }[]
  people?: { itemId: string; replace: string; with: string; role?: string; rule?: string }[]
  unlink?: { itemId: string; person: string; rule?: string }[]
  aliases?: { person: string; add: string; rule?: string }[]
  rename?: { person: string; to: string; rule?: string }[]
  dropAliases?: { person: string; remove: string; rule?: string }[]
  deletePeople?: { person: string; rule?: string }[]
}
type LogEntry = { kind: string; target: string; field?: string; before?: unknown; after?: unknown; note?: string }

const ids = (v: unknown) => ((v as unknown[]) ?? []).map((x) => (typeof x === 'object' && x ? (x as { id: number }).id : (x as number)))

function aatUris(): Map<string, string> {
  const map = new Map<string, string>()
  const file = path.join(PIPELINE_DIR, 'vocab', 'aat_genre.txt')
  if (!fs.existsSync(file)) return map
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([^#]+?)\s*#\s*aat:(\d+)/.exec(line)
    if (m) map.set(m[1].toLowerCase(), `http://vocab.getty.edu/aat/${m[2]}`)
  }
  return map
}

async function save(payload: Payload, item: Item, data: Record<string, unknown>) {
  if (DRY_RUN) return
  const draft = item._status !== 'published'
  await payload.update({
    collection: 'items',
    id: item.id,
    draft,
    data: { ...data, _status: draft ? 'draft' : 'published' },
    overrideAccess: true,
    context: { maintenance: true },
  })
}

async function itemById(payload: Payload, itemId: string) {
  const { docs } = await payload.find({ collection: 'items', where: { itemId: { equals: itemId } }, draft: true, depth: 0, limit: 1, overrideAccess: true })
  return docs[0] as Item | undefined
}

async function main() {
  if (!PLAN) throw new Error('Set PLAN to the correction plan (JSON).')
  const plan = JSON.parse(fs.readFileSync(path.resolve(PLAN), 'utf8')) as Plan
  const payload = await getPayload({ config })
  const log: LogEntry[] = []

  // 1. Subject terms: authorized FAST form, merging into an existing term where there is one.
  for (const { from, to } of plan.subjects ?? []) {
    const find = async (name: string) =>
      (await payload.find({ collection: 'subjects', where: { name: { equals: name } }, depth: 0, limit: 1, overrideAccess: true })).docs[0] as { id: number } | undefined
    const source = await find(from)
    if (!source) {
      log.push({ kind: 'subject', target: from, note: 'not on the site; skipped' })
      continue
    }
    const target = from.toLowerCase() === to.toLowerCase() ? undefined : await find(to)
    if (!target) {
      if (!DRY_RUN) await payload.update({ collection: 'subjects', id: source.id, data: { name: to }, overrideAccess: true })
      log.push({ kind: 'subject', target: from, field: 'name', before: from, after: to, note: 'renamed' })
      continue
    }
    const { docs } = await payload.find({ collection: 'items', where: { subjects: { in: [source.id] } }, draft: true, depth: 0, pagination: false, overrideAccess: true })
    for (const item of docs as Item[]) {
      const before = ids(item.subjects)
      const after = [...new Set(before.map((x) => (x === source.id ? target.id : x)))]
      await save(payload, item, { subjects: after })
      log.push({ kind: 'item', target: item.itemId, field: 'subjects', before: from, after: to, note: 'merged into the existing term' })
    }
    if (!DRY_RUN) await payload.delete({ collection: 'subjects', id: source.id, overrideAccess: true })
    log.push({ kind: 'subject', target: from, note: `merged into "${to}" (${docs.length} items) and deleted` })
  }

  // 2. Item fields.
  for (const entry of plan.items ?? []) {
    const item = await itemById(payload, entry.itemId)
    if (!item) {
      log.push({ kind: 'item', target: entry.itemId, note: 'not found; skipped' })
      continue
    }
    const data: Record<string, unknown> = {}
    const archival = { ...(item.archival ?? {}) } as Record<string, unknown>
    for (const [field, value] of Object.entries(entry.set)) {
      if (field.startsWith('archival.')) {
        const key = field.slice('archival.'.length)
        log.push({ kind: 'item', target: entry.itemId, field, before: archival[key] ?? null, after: value, note: (entry.rules ?? []).join(' ') })
        archival[key] = value
        data.archival = archival
      } else {
        log.push({ kind: 'item', target: entry.itemId, field, before: (item as unknown as Record<string, unknown>)[field] ?? null, after: value, note: (entry.rules ?? []).join(' ') })
        data[field] = value
      }
    }
    await save(payload, item, data)
  }

  // 3. Genres.
  const aat = aatUris()
  for (const { itemId, add, rule } of plan.genres ?? []) {
    const item = await itemById(payload, itemId)
    if (!item) continue
    let genre = (await payload.find({ collection: 'genres', where: { name: { equals: add } }, depth: 0, limit: 1, overrideAccess: true })).docs[0] as { id: number } | undefined
    if (!genre && !DRY_RUN) {
      genre = (await payload.create({ collection: 'genres', data: { name: add, authorityUri: aat.get(add.toLowerCase()) ?? null }, overrideAccess: true })) as { id: number }
      log.push({ kind: 'genre', target: add, note: 'created' })
    }
    const before = ids(item.genres)
    if (genre && before.includes(genre.id)) continue
    await save(payload, item, { genres: [...before, ...(genre ? [genre.id] : [])] })
    log.push({ kind: 'item', target: itemId, field: 'genres', before: null, after: add, note: rule ?? '' })
  }

  // 4. Which person an item is linked to. Both records must exist; nothing is created or merged.
  const personByName = async (name: string) =>
    (await payload.find({ collection: 'people', where: { name: { equals: name } }, depth: 0, limit: 2, overrideAccess: true })).docs as {
      id: number
      name: string
      aliases?: { value: string }[] | null
    }[]
  for (const { itemId, replace, with: to, role, rule } of plan.people ?? []) {
    const item = await itemById(payload, itemId)
    const [from] = await personByName(replace)
    const target = await personByName(to)
    if (!item || !from || target.length !== 1) {
      log.push({ kind: 'item', target: itemId, field: 'people', note: `skipped: ${!item ? 'item not found' : !from ? `"${replace}" not found` : `"${to}" matches ${target.length} records`}` })
      continue
    }
    let changed = 0
    const rows = (item.people ?? []).map((row) => {
      const id = typeof row.person === 'object' && row.person ? row.person.id : row.person
      if (id !== from.id || (role && row.role !== role)) return row
      changed++
      return { ...row, person: target[0].id }
    })
    if (!changed) {
      log.push({ kind: 'item', target: itemId, field: 'people', note: `"${replace}" is not linked${role ? ` as ${role}` : ''}; skipped` })
      continue
    }
    await save(payload, item, { people: rows })
    log.push({ kind: 'item', target: itemId, field: 'people', before: replace, after: to, note: rule ?? '' })
  }

  // A person taken off an item; the record stays (deletePeople removes it once nothing links it).
  for (const { itemId, person, rule } of plan.unlink ?? []) {
    const item = await itemById(payload, itemId)
    const found = await personByName(person)
    if (!item || found.length !== 1) {
      log.push({ kind: 'item', target: itemId, field: 'people', note: `unlink skipped: ${!item ? 'item not found' : `"${person}" matches ${found.length} records`}` })
      continue
    }
    const rows = (item.people ?? []).filter((row) => (typeof row.person === 'object' && row.person ? row.person.id : row.person) !== found[0].id)
    if (rows.length === (item.people ?? []).length) continue
    await save(payload, item, { people: rows })
    log.push({ kind: 'item', target: itemId, field: 'people', before: person, after: null, note: rule ?? '' })
  }

  // 5. Spellings of a person's name found in the documents.
  for (const { person, add, rule } of plan.aliases ?? []) {
    const found = await personByName(person)
    if (found.length !== 1) {
      log.push({ kind: 'person', target: person, field: 'aliases', note: `skipped: matches ${found.length} records` })
      continue
    }
    const aliases = found[0].aliases ?? []
    if (aliases.some((a) => a.value === add)) continue
    if (!DRY_RUN) await payload.update({ collection: 'people', id: found[0].id, data: { aliases: [...aliases, { value: add }] }, overrideAccess: true })
    log.push({ kind: 'person', target: person, field: 'aliases', before: null, after: add, note: rule ?? '' })
  }

  // 6. Person records named from a misreading. The old name is not kept as an alias: it was never
  // a spelling anyone used.
  for (const { person, to, rule } of plan.rename ?? []) {
    const found = await personByName(person)
    const taken = await personByName(to)
    const slug = slugify(to)
    const slugTaken = (await payload.find({ collection: 'people', where: { slug: { equals: slug } }, depth: 0, limit: 1, overrideAccess: true })).docs.length > 0
    if (found.length !== 1 || taken.length) {
      log.push({ kind: 'person', target: person, field: 'name', note: `skipped: ${found.length !== 1 ? `matches ${found.length} records` : `"${to}" already exists; use people`}` })
      continue
    }
    const data = slugTaken ? { name: to } : { name: to, slug }
    if (!DRY_RUN) await payload.update({ collection: 'people', id: found[0].id, data, overrideAccess: true })
    log.push({ kind: 'person', target: person, field: 'name', before: person, after: to, note: `${rule ?? ''}${slugTaken ? ' (slug kept: taken)' : ''}`.trim() })
  }

  // 7. Spellings that came from a misreading. Search finds a person by every alias, so a spelling no
  // document uses only leads to the wrong place.
  for (const { person, remove, rule } of plan.dropAliases ?? []) {
    const found = await personByName(person)
    if (found.length !== 1) {
      log.push({ kind: 'person', target: person, field: 'aliases', note: `skipped: matches ${found.length} records` })
      continue
    }
    const aliases = found[0].aliases ?? []
    const kept = aliases.filter((a) => a.value !== remove)
    if (kept.length === aliases.length) continue
    if (!DRY_RUN) await payload.update({ collection: 'people', id: found[0].id, data: { aliases: kept }, overrideAccess: true })
    log.push({ kind: 'person', target: person, field: 'aliases', before: remove, after: null, note: rule ?? '' })
  }

  // 8. Records left with no item after their items were moved to the right person. Deleting is
  // permanent (the record's own versions go with it; old item versions keep an empty person row).
  for (const { person, rule } of plan.deletePeople ?? []) {
    const found = await personByName(person)
    if (found.length !== 1) {
      log.push({ kind: 'person', target: person, note: `delete skipped: matches ${found.length} records` })
      continue
    }
    const linked = new Set<string>()
    for (const draft of [false, true]) {
      const { docs } = await payload.find({ collection: 'items', where: { 'people.person': { equals: found[0].id } }, draft, depth: 0, limit: 100, overrideAccess: true })
      for (const d of docs as Item[]) linked.add(d.itemId)
    }
    if (linked.size) {
      log.push({ kind: 'person', target: person, note: `delete skipped: linked from ${[...linked].join(', ')}` })
      continue
    }
    if (!DRY_RUN) await payload.delete({ collection: 'people', id: found[0].id, overrideAccess: true })
    log.push({ kind: 'person', target: person, before: { id: found[0].id, name: found[0].name, aliases: (found[0].aliases ?? []).map((a) => a.value) }, after: null, note: `deleted${rule ? `: ${rule}` : ''}` })
  }

  const summary = log.reduce<Record<string, number>>((acc, e) => ((acc[`${e.kind}${e.field ? `.${e.field}` : ''}`] = (acc[`${e.kind}${e.field ? `.${e.field}` : ''}`] ?? 0) + 1), acc), {})
  console.log(DRY_RUN ? 'DRY_RUN: nothing written.' : 'Applied.', summary)
  if (LOG) fs.writeFileSync(path.resolve(LOG), JSON.stringify({ at: new Date().toISOString(), dryRun: DRY_RUN, plan: PLAN, log }, null, 1))
  process.exit(0)
}

// Awaited at the top level: `payload run` exits once this module has loaded.
try {
  await main()
} catch (err) {
  console.error(err)
  process.exit(1)
}
