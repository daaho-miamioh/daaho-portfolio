/**
 * Write catalog fields from a partner's metadata into draft items: title, date, language, the
 * collection on this site, subjects, and the archival creator, dimensions, type and repository.
 *
 *   CATALOG=data/catalog/asianfest-cml-2026-12-07.json DRY_RUN=1 pnpm apply:catalog   report only
 *   CATALOG=... pnpm apply:catalog:production                                        the live site
 *
 * The file holds { items: [{ itemId, set?, title?, date?, language?, subjects?, archival?: { creator?,
 * dimensions?, type?, repository? } }] }; `set` is the collection's slug. `subjects` replaces the item's subjects
 * with these headings, in this order, creating a term that is not on the site yet, as the pipeline
 * import does; give only headings on the pipeline's approved FAST list. Fields left out are not touched.
 *
 * Drafts only, like a pipeline refresh: an item that is published, or has any review box ticked, is
 * left as it is, so this never overwrites what an editor has checked. The change is made on the
 * item's latest version, which is what staff see, and is saved as a new draft version, so History
 * shows it and can restore what was there.
 */
import fs from 'node:fs'
import path from 'node:path'

import config from '@payload-config'
import { getPayload } from 'payload'

type Entry = {
  itemId: string
  set?: string
  title?: string
  date?: string
  language?: string
  subjects?: string[]
  archival?: { creator?: string; dimensions?: string; type?: string; repository?: string }
}

type Doc = {
  _status?: string | null
  review?: Record<string, unknown> | null
  set?: number | null
  archival?: Record<string, unknown> | null
  [field: string]: unknown
}

const FILE = process.env.CATALOG
const DRY_RUN = !!process.env.DRY_RUN
const REVIEW_BOXES = ['titleChecked', 'descriptionChecked', 'transcriptChecked', 'linksChecked']

function describeDatabase(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    return `${u.hostname}${u.pathname} (${process.env.NODE_ENV === 'production' ? 'production mode' : 'development mode'})`
  } catch {
    return '(DATABASE_URL not set)'
  }
}

async function main() {
  if (!FILE) throw new Error('Set CATALOG to the JSON file of fields to write.')
  const entries = (JSON.parse(fs.readFileSync(path.resolve(FILE), 'utf8')) as { items: Entry[] }).items
  console.log(`Target database: ${describeDatabase()}${DRY_RUN ? '  [dry run: nothing is written]' : ''}`)
  console.log(`Catalog: ${FILE} (${entries.length} items)`)

  const payload = await getPayload({ config })
  if (process.env.NODE_ENV === 'production') {
    const applied = await payload.find({ collection: 'payload-migrations', limit: 0, overrideAccess: true }).then((r) => r.totalDocs).catch(() => 0)
    if (!applied) {
      console.error('\nThis database has no migrations applied, so it is not the database your deployment uses. Stopping.\n')
      process.exit(1)
    }
  }

  let written = 0
  for (const e of entries) {
    const found = (await payload.find({ collection: 'items', where: { itemId: { equals: e.itemId } }, draft: true, depth: 0, limit: 1, overrideAccess: true })).docs[0]
    if (!found) {
      console.log(`  ${e.itemId}: not found, skipped`)
      continue
    }
    // The latest version: a never-published draft's main row can be out of date.
    const doc = (await payload.findByID({ collection: 'items', id: found.id, draft: true, depth: 0, overrideAccess: true })) as unknown as Doc
    if (doc._status === 'published' || REVIEW_BOXES.some((k) => doc.review?.[k])) {
      console.log(`  ${e.itemId}: published or partly reviewed; left as it is`)
      continue
    }

    const data: Record<string, unknown> = {}
    const changes: string[] = []
    const note = (label: string, before: unknown, after: unknown) => {
      if ((before ?? '') !== (after ?? '')) changes.push(`    ${label}: ${JSON.stringify(before ?? null)} -> ${JSON.stringify(after)}`)
    }
    for (const key of ['title', 'date', 'language'] as const) {
      if (e[key] === undefined) continue
      note(key, doc[key], e[key])
      data[key] = e[key]
    }
    if (e.set) {
      const set = (await payload.find({ collection: 'sets', where: { slug: { equals: e.set } }, draft: true, depth: 0, limit: 1, overrideAccess: true })).docs[0]
      if (!set) throw new Error(`${e.itemId}: no collection with slug "${e.set}"`)
      if (doc.set !== set.id) {
        changes.push(`    collection: ${JSON.stringify(doc.set ?? null)} -> ${set.id} (${e.set})`)
        data.set = set.id
      }
    }
    if (e.subjects) {
      const ids: number[] = []
      for (const name of e.subjects) {
        let term = (await payload.find({ collection: 'subjects', where: { name: { equals: name } }, depth: 0, limit: 1, overrideAccess: true })).docs[0]
        if (!term && !DRY_RUN) term = await payload.create({ collection: 'subjects', data: { name }, overrideAccess: true })
        if (!term) changes.push(`    (new subject term: ${name})`)
        else ids.push(term.id)
      }
      const before = ((doc.subjects as (number | { id: number })[] | null) ?? []).map((t) => (typeof t === 'object' ? t.id : t))
      if (DRY_RUN ? ids.length !== e.subjects.length || before.join() !== ids.join() : before.join() !== ids.join()) {
        changes.push(`    subjects: ${JSON.stringify(before)} -> ${JSON.stringify(e.subjects)}`)
        data.subjects = ids
      }
    }
    if (e.archival) {
      for (const [k, v] of Object.entries(e.archival)) note(`archival.${k}`, doc.archival?.[k], v)
      data.archival = { ...(doc.archival ?? {}), ...e.archival }
    }

    if (!changes.length) {
      console.log(`  ${e.itemId}: already as in the catalog`)
      continue
    }
    console.log(`  ${e.itemId}:`)
    for (const c of changes) console.log(c)
    if (DRY_RUN) continue
    await payload.update({ collection: 'items', id: found.id, draft: true, data: { ...data, _status: 'draft' }, overrideAccess: true })
    written++
  }
  console.log(DRY_RUN ? '\nDRY_RUN set: nothing written.' : `\nDone: ${written} items updated (as draft versions).`)
  process.exit(0)
}

// `payload run` exits once this module finishes evaluating, so the work must be awaited here.
try {
  await main()
} catch (err) {
  console.error(err)
  process.exit(1)
}
