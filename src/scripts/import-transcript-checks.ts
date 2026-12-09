/**
 * Bring in the places to check that the metadata pipeline found (scripts/second_reading.py marks):
 * where a second AI reading or the catalog record disagrees with a transcript. Signed-in staff see
 * them as marks on the item page until the transcript is checked.
 *
 *   CHECKS=path/to/marks.json pnpm import:checks                 local database
 *   CHECKS=path/to/marks.json DRY_RUN=1 pnpm import:checks       list what would change
 *   CHECKS=path/to/marks.json pnpm import:checks:production      the live database
 *
 * One record per item; an item's earlier places are replaced. Items and their transcripts are not
 * touched. An item already checked, or not found, is skipped and reported.
 */
import fs from 'fs'
import path from 'path'
import { getPayload } from 'payload'

import config from '@payload-config'
import type { Item } from '@/payload-types'

const CHECKS = process.env.CHECKS ? path.resolve(process.env.CHECKS) : ''
const DRY_RUN = !!process.env.DRY_RUN

type Mark = { quote: string; prefix?: string; suffix?: string; start?: number; note?: string; source?: string; kind?: string }
type File = { madeAt?: string; items: { itemId: string; source?: string; marks: Mark[] }[] }

function describeDatabase(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    return `${u.hostname}${u.pathname} (${process.env.NODE_ENV === 'production' ? 'production mode' : 'development mode'})`
  } catch {
    return '(DATABASE_URL not set)'
  }
}

async function main() {
  if (!CHECKS) {
    console.error('Set CHECKS to the marks file from the pipeline (scripts/second_reading.py marks).')
    process.exit(1)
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

  const file = JSON.parse(fs.readFileSync(CHECKS, 'utf8')) as File
  const skipped: string[] = []
  let written = 0
  for (const { itemId, source, marks } of file.items) {
    const item = (await payload.find({ collection: 'items', where: { itemId: { equals: itemId } }, limit: 1, depth: 0, draft: true, overrideAccess: true }))
      .docs[0] as Item | undefined
    if (!item) {
      skipped.push(`${itemId}: no such item`)
      continue
    }
    if (item.review?.transcriptChecked) {
      skipped.push(`${itemId}: transcript already checked`)
      continue
    }
    const data = { item: item.id, source: source ?? '', madeAt: file.madeAt ?? new Date().toISOString(), count: marks.length, marks }
    const existing = (await payload.find({ collection: 'transcript-checks', where: { item: { equals: item.id } }, limit: 1, depth: 0, overrideAccess: true })).docs[0]
    console.log(`${itemId}: ${marks.length} ${marks.length === 1 ? 'place' : 'places'}${existing ? ' (replacing earlier ones)' : ''}`)
    if (DRY_RUN) continue
    if (existing) await payload.update({ collection: 'transcript-checks', id: existing.id, data, overrideAccess: true })
    else await payload.create({ collection: 'transcript-checks', data, overrideAccess: true })
    written++
  }
  console.log(`\n${DRY_RUN ? 'Would write' : 'Wrote'} ${DRY_RUN ? file.items.length - skipped.length : written} items.`)
  if (skipped.length) console.log(`Skipped:\n${skipped.map((s) => `  ${s}`).join('\n')}`)
  process.exit(0)
}

await main()
