/**
 * Put items on hold (or change their hold), from a list: data/catalog/holds-*.json, entries
 * { itemId, hold, holdNote }. On hold keeps an item from being made public (hooks/items.ts).
 *
 *   HOLDS=data/catalog/holds-2026-12-18.json pnpm apply:holds                 local database
 *   HOLDS=data/catalog/holds-2026-12-18.json DRY_RUN=1 pnpm apply:holds       list what would change
 *   HOLDS=data/catalog/holds-2026-12-18.json pnpm apply:holds:production      the live database
 *
 * Only items that are not public are changed: a public item on hold would still be public, so it is
 * reported for an editor to decide. Nothing else on the item changes, and it stays not public.
 */
import fs from 'fs'
import path from 'path'
import { getPayload } from 'payload'

import config from '@payload-config'
import { HOLD_REASONS } from '@/lib/itemStatus'
import type { Item } from '@/payload-types'

const HOLDS = process.env.HOLDS ? path.resolve(process.env.HOLDS) : ''
const DRY_RUN = !!process.env.DRY_RUN

type Entry = { itemId: string; hold: Item['hold']; holdNote?: string }

function describeDatabase(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    return `${u.hostname}${u.pathname} (${process.env.NODE_ENV === 'production' ? 'production mode' : 'development mode'})`
  } catch {
    return '(DATABASE_URL not set)'
  }
}

async function main() {
  if (!HOLDS) {
    console.error('Set HOLDS to a holds file, e.g. data/catalog/holds-2026-12-18.json.')
    process.exit(1)
  }
  const { items } = JSON.parse(fs.readFileSync(HOLDS, 'utf8')) as { items: Entry[] }
  const reasons = new Set<string>(HOLD_REASONS.map((r) => r.value))
  for (const e of items) if (e.hold && !reasons.has(e.hold)) throw new Error(`${e.itemId}: unknown hold "${e.hold}"`)

  console.log(`Target database: ${describeDatabase()}${DRY_RUN ? '  [dry run: nothing is written]' : ''}`)
  const payload = await getPayload({ config })
  if (process.env.NODE_ENV === 'production') {
    const applied = await payload.find({ collection: 'payload-migrations', limit: 0, overrideAccess: true }).then((r) => r.totalDocs).catch(() => 0)
    if (!applied) {
      console.error('\nThis database has no migrations applied, so it is not the database your deployment uses. Stopping.\n')
      process.exit(1)
    }
  }

  const counts = { set: 0, same: 0 }
  const skipped: string[] = []
  for (const e of items) {
    const latest = (await payload.find({ collection: 'items', where: { itemId: { equals: e.itemId } }, limit: 1, depth: 0, draft: true, overrideAccess: true }))
      .docs[0] as Item | undefined
    if (!latest) {
      skipped.push(`${e.itemId}: no such item`)
      continue
    }
    const main = await payload.findByID({ collection: 'items', id: latest.id, draft: false, depth: 0, overrideAccess: true })
    if (main._status === 'published' || latest._status === 'published') {
      skipped.push(`${e.itemId}: public; make it not public first if it should be on hold`)
      continue
    }
    if (latest.hold === e.hold && (latest.holdNote ?? '') === (e.holdNote ?? '')) {
      counts.same++
      continue
    }
    console.log(`  ${e.itemId}: ${latest.hold ?? 'no hold'} → ${e.hold ?? 'no hold'}`)
    if (!DRY_RUN) {
      await payload.update({
        collection: 'items',
        id: latest.id,
        draft: true,
        data: { hold: e.hold ?? null, holdNote: e.holdNote ?? null, _status: 'draft' },
        context: { maintenance: true },
        overrideAccess: true,
      })
    }
    counts.set++
  }
  console.log(`\n${DRY_RUN ? 'Would set' : 'Set'} ${counts.set}; already so ${counts.same}.`)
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
