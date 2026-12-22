/**
 * Record checks that people already did, from a list: data/catalog/*checks*.json, entries
 * { itemId, checks: { transcriptChecked?: true, ... }, checkedBy: '<user name>' }, plus the file's
 * `note` (or an entry's own), which is added to the item's staff notes.
 *
 *   LIST=data/catalog/jinming-transcript-checks-2026-12-19.json DRY_RUN=1 pnpm apply:checks   list only
 *   LIST=... pnpm apply:checks                    local database
 *   LIST=... pnpm apply:checks:production         the live database
 *
 * For work done off the site (on paper, in a spreadsheet, in someone's notes): the boxes are ticked and
 * "Last checked by" names the person who did the checking, not whoever runs this. Only the boxes named
 * are ticked; none is ever unticked. A published item stays published, a draft stays a draft. The
 * earlier state is in Versions.
 *
 * A staff note sentence that says the item still needs checking (fix-transcripts' wording) is taken
 * out, since the check is now recorded.
 */
import fs from 'fs'
import path from 'path'
import { getPayload } from 'payload'

import config from '@payload-config'
import { CHECKS, type CheckName } from '@/lib/publicView'
import type { Item } from '@/payload-types'

const LIST = process.env.LIST ? path.resolve(process.env.LIST) : ''
const DRY_RUN = !!process.env.DRY_RUN
const STILL_NEEDS = / ?It still needs one read-through against the scan before it is checked\./g

type Entry = { itemId: string; checks: Partial<Record<CheckName, true>>; checkedBy: string; note?: string }

function describeDatabase(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    return `${u.hostname}${u.pathname} (${process.env.NODE_ENV === 'production' ? 'production mode' : 'development mode'})`
  } catch {
    return '(DATABASE_URL not set)'
  }
}

async function main() {
  if (!LIST) {
    console.error('Set LIST to a checks file, e.g. data/catalog/jinming-transcript-checks-2026-12-19.json.')
    process.exit(1)
  }
  const file = JSON.parse(fs.readFileSync(LIST, 'utf8')) as { note?: string; items: Entry[] }
  const names = new Set<string>(CHECKS.map((c) => c.name))
  for (const e of file.items) {
    for (const k of Object.keys(e.checks)) if (!names.has(k)) throw new Error(`${e.itemId}: unknown check "${k}"`)
  }

  console.log(`Target database: ${describeDatabase()}${DRY_RUN ? '  [dry run: nothing is written]' : ''}`)
  const payload = await getPayload({ config })
  if (process.env.NODE_ENV === 'production') {
    const applied = await payload.find({ collection: 'payload-migrations', limit: 0, overrideAccess: true }).then((r) => r.totalDocs).catch(() => 0)
    if (!applied) {
      console.error('\nThis database has no migrations applied, so it is not the database your deployment uses. Stopping.\n')
      process.exit(1)
    }
  }

  const userIds = new Map<string, number>()
  for (const name of new Set(file.items.map((e) => e.checkedBy))) {
    const found = await payload.find({ collection: 'users', where: { name: { equals: name } }, limit: 2, depth: 0, overrideAccess: true })
    if (found.docs.length !== 1) throw new Error(`"${name}": ${found.docs.length} users have this name; need exactly one`)
    userIds.set(name, found.docs[0].id)
  }

  let written = 0
  const skipped: string[] = []
  for (const e of file.items) {
    const item = (await payload.find({ collection: 'items', where: { itemId: { equals: e.itemId } }, limit: 1, depth: 0, draft: true, overrideAccess: true }))
      .docs[0] as Item | undefined
    if (!item) {
      skipped.push(`${e.itemId}: no such item`)
      continue
    }
    const review = item.review ?? {}
    const toTick = (Object.keys(e.checks) as CheckName[]).filter((k) => review[k] !== true)
    if (!toTick.length) {
      skipped.push(`${e.itemId}: already checked`)
      continue
    }
    const note = (e.note ?? file.note ?? '').trim()
    const notes = [(review.notes ?? '').replace(STILL_NEEDS, '').trim(), note].filter(Boolean).join('\n\n')
    console.log(`  ${e.itemId} (${item._status}): tick ${toTick.join(', ')}; last checked by ${e.checkedBy}`)
    if (!DRY_RUN) {
      await payload.update({
        collection: 'items',
        id: item.id,
        data: {
          review: { ...review, ...Object.fromEntries(toTick.map((k) => [k, true])), reviewedBy: userIds.get(e.checkedBy), notes },
          _status: item._status,
        } as Partial<Item>,
        draft: item._status !== 'published',
        depth: 0,
        overrideAccess: true,
        context: { maintenance: true },
      })
    }
    written++
  }
  console.log(`\n${DRY_RUN ? 'Would mark' : 'Marked'} ${written} items.`)
  if (skipped.length) console.log(`Skipped:\n${skipped.map((s) => `  ${s}`).join('\n')}`)
  process.exit(0)
}

// `payload run` exits once this module finishes evaluating, so the work must be awaited here.
try {
  await main()
} catch (err) {
  console.error(err)
  process.exit(1)
}
