/**
 * Import items described in a manifest: scans, a transcript made outside the pipeline, and a first
 * catalog record, into a collection the manifest also describes. Written for the Cincinnati JACL
 * newsletter (data/catalog/jacl-grains-of-rice.json), whose transcripts were made by hand-checked
 * Claude reading rather than by the metadata pipeline.
 *
 *   MANIFEST=data/catalog/x.json pnpm import:manifest                 local database
 *   MANIFEST=data/catalog/x.json DRY_RUN=1 pnpm import:manifest       list what would change
 *   MANIFEST=data/catalog/x.json pnpm import:manifest:production      the live database and bucket
 *
 * Create-only, like import-asianfest: the collection and any item that already exist are left as
 * they are, and a scan already uploaded (matched by its filename) is reused, so a run that stops
 * halfway can be repeated. Items are always created as drafts.
 */
import fs from 'fs'
import path from 'path'
import { getPayload, type Payload } from 'payload'

import config from '@payload-config'
import type { Item, ItemSet } from '@/payload-types'

const MANIFEST = process.env.MANIFEST ? path.resolve(process.env.MANIFEST) : ''
const DRY_RUN = !!process.env.DRY_RUN

type SetEntry = Pick<ItemSet, 'title' | 'shortTitle' | 'kind' | 'color' | 'order' | 'summary' | 'holder' | 'url'> & {
  slug: string
  /** "draft" keeps the collection to signed-in staff. Defaults to draft. */
  status?: 'draft' | 'published'
}
type Entry = {
  itemId: string
  title: string
  date?: string
  description?: string
  language?: string
  format?: Item['format']
  scans: { file: string; label?: string }[]
  /** Relative to the manifest. */
  transcriptFile?: string
  ai?: { model?: string; promptVersion?: string }
  archival?: Record<string, string>
  notes?: string
  issues?: string[]
}
type Manifest = { scansDir: string; set: SetEntry; items: Entry[] }

function describeDatabase(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    return `${u.hostname}${u.pathname} (${process.env.NODE_ENV === 'production' ? 'production mode' : 'development mode'})`
  } catch {
    return '(DATABASE_URL not set)'
  }
}

async function findOne(payload: Payload, collection: 'media' | 'items' | 'sets', field: string, value: string) {
  const res = await payload.find({ collection, where: { [field]: { equals: value } }, limit: 1, depth: 0, draft: true, overrideAccess: true })
  return res.docs[0] as { id: number } | undefined
}

async function main() {
  if (!MANIFEST) {
    console.error('Set MANIFEST to a manifest file, e.g. data/catalog/jacl-grains-of-rice.json.')
    process.exit(1)
  }
  const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) as Manifest
  const here = path.dirname(MANIFEST)
  const scansDir = path.resolve(m.scansDir)

  // Check every file before writing anything.
  for (const e of m.items) {
    for (const s of e.scans) if (!fs.existsSync(path.join(scansDir, s.file))) throw new Error(`${e.itemId}: no scan ${s.file} in ${scansDir}`)
    if (e.transcriptFile && !fs.existsSync(path.resolve(here, e.transcriptFile))) throw new Error(`${e.itemId}: no transcript at ${e.transcriptFile}`)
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

  let setId = (await findOne(payload, 'sets', 'slug', m.set.slug))?.id
  if (setId) console.log(`Collection "${m.set.title}": already exists, left as it is`)
  else if (DRY_RUN) console.log(`Collection "${m.set.title}": would be created (${m.set.status ?? 'draft'})`)
  else {
    const { status, ...fields } = m.set
    const doc = await payload.create({ collection: 'sets', data: { ...fields, _status: status ?? 'draft' }, draft: (status ?? 'draft') === 'draft', overrideAccess: true })
    setId = doc.id
    console.log(`Collection "${m.set.title}": created (${status ?? 'draft'})`)
  }

  const counts = { items: 0, itemsSkipped: 0, media: 0 }
  for (const e of m.items) {
    if (await findOne(payload, 'items', 'itemId', e.itemId)) {
      console.log(`  ${e.itemId}: already exists, left as it is`)
      counts.itemsSkipped++
      continue
    }
    const transcript = e.transcriptFile ? fs.readFileSync(path.resolve(here, e.transcriptFile), 'utf8').trim() : undefined
    if (DRY_RUN) {
      console.log(`  ${e.itemId}: would be created, ${e.scans.length} pages, transcript ${transcript ? `${transcript.length} characters` : 'none'}`)
      counts.items++
      continue
    }
    const pages = []
    for (const [i, s] of e.scans.entries()) {
      let media = await findOne(payload, 'media', 'sourceFilename', s.file)
      if (!media) {
        media = await payload.create({
          collection: 'media',
          data: { alt: `Page ${i + 1} of "${e.title}"`, sourceFilename: s.file, public: false },
          filePath: path.join(scansDir, s.file),
          overrideAccess: true,
        })
        counts.media++
      }
      pages.push({ image: media.id, label: s.label ?? null })
    }
    await payload.create({
      collection: 'items',
      draft: true,
      data: {
        itemId: e.itemId,
        title: e.title,
        date: e.date,
        description: e.description,
        language: e.language,
        format: e.format ?? 'document',
        set: setId,
        pages,
        transcript,
        ai: e.ai,
        archival: e.archival,
        review: { notes: e.notes },
        importIssues: (e.issues ?? []).map((issue) => ({ issue })),
        _status: 'draft',
      },
      overrideAccess: true,
    })
    counts.items++
    console.log(`  ${e.itemId}: imported, ${pages.length} pages`)
  }

  console.log(
    DRY_RUN
      ? `\nDRY_RUN set: nothing written. ${counts.items} items would be created, ${counts.itemsSkipped} already there.`
      : `\nDone: ${counts.items} items created, ${counts.itemsSkipped} already there, ${counts.media} scans uploaded.`,
  )
  process.exit(0)
}

// `payload run` exits once this module finishes evaluating, so the work must be awaited here.
try {
  await main()
} catch (err) {
  console.error(err)
  process.exit(1)
}
