import {
  APIError,
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'

import type { Item, Person, User } from '@/payload-types'

/**
 * Merge duplicate people records into one, as a single transaction, and undo a merge.
 *
 * The importer only proposes duplicates ("Upham, A. H." / "Upham, Alfred H."); a person decides.
 * Merging repoints every item at the surviving record, folds the other spellings into its aliases,
 * records what was merged — so the importer maps those names to the survivor instead of recreating
 * them — and deletes the merged records. Any failure rolls the whole merge back.
 *
 * Every merge also returns a snapshot of what it changed. Undoing a merge (undoMerge) recreates the
 * merged records from it, points each item back at the record it named before, and takes the folded
 * spellings off the survivor. The recreated records get new ids; their names, page addresses and
 * import keys are the old ones.
 */

const ROLE_RANK: Record<string, number> = { creator: 0, interviewee: 1, interviewer: 1, correspondent: 2, contributor: 3 }
type Row = NonNullable<Item['people']>[number]
type PlainRow = { person: number; role: Row['role'] }
const idOf = (v: number | { id: number } | null | undefined) => (typeof v === 'object' && v ? v.id : v ?? undefined)
const ids = (list: (number | { id: number })[] | null | undefined) => (list ?? []).map((d) => idOf(d)!).filter((id) => id !== undefined)
const plainRows = (rows: Row[] | null | undefined): PlainRow[] =>
  (rows ?? []).flatMap((r) => (idOf(r.person) === undefined ? [] : [{ person: idOf(r.person)!, role: r.role }]))

type MergedFrom = { name?: string | null; importKey?: string | null; mergedAt?: string | null; mergedBy?: number | null }
const plainMergedFrom = (list: Person['mergedFrom']): MergedFrom[] =>
  (list ?? []).map(({ name, importKey, mergedAt, mergedBy }) => ({ name, importKey, mergedAt, mergedBy: idOf(mergedBy) ?? null }))

/** A person record as it was before a merge deleted it, enough to recreate it. */
type PersonCopy = {
  id: number
  name: string
  slug?: string | null
  kind: Person['kind']
  dates?: string | null
  bio?: Person['bio']
  aliases: string[]
  possibleDuplicates: number[]
  public?: boolean | null
  importKey?: string | null
  mergedFrom: MergedFrom[]
  needsReview?: boolean | null
  status: 'draft' | 'published'
}

export type MergeSnapshot = {
  mergedAt: string
  survivorId: number
  survivorBefore: { aliases: string[]; possibleDuplicates: number[]; mergedFromCount: number; needsReview: boolean; dates: string | null; bio: Person['bio'] | null }
  survivorAfter: { aliases: string[]; mergedFromCount: number; needsReview: boolean; dates: string | null; bio: Person['bio'] | null }
  removed: PersonCopy[]
  items: { id: number; before: PlainRow[] }[]
  pointing: { id: number; before: number[] }[]
}

export type DifferentSnapshot = { people: { id: number; before: number[] }[] }

export function canEdit(user: User | null | undefined) {
  return user?.role === 'admin' || user?.role === 'editor'
}

/** Repoint rows at the survivor; one row per person, keeping the most significant role. */
export function remapRows(rows: Row[], merged: Set<number>, survivor: number): Row[] {
  const best = new Map<number, Row>()
  const order: number[] = []
  for (const row of rows) {
    const original = idOf(row.person)
    if (original === undefined) continue
    const person = merged.has(original) ? survivor : original
    const current = best.get(person)
    if (!current) order.push(person)
    if (!current || (ROLE_RANK[row.role] ?? 9) < (ROLE_RANK[current.role] ?? 9)) best.set(person, { person, role: row.role })
  }
  return order.map((id) => best.get(id)!)
}

/**
 * The rows an item should have after an undo: the rows it had before the merge, with each merged
 * record replaced by its recreated copy, plus any person linked to it since. The survivor stays only
 * if the item named it before the merge.
 */
export function restoreRows(before: PlainRow[], current: PlainRow[], survivor: number, newId: Map<number, number>): PlainRow[] {
  const restored = before.map((r) => ({ person: newId.get(r.person) ?? r.person, role: r.role }))
  const had = new Set(before.map((r) => r.person))
  const seen = new Set(restored.map((r) => r.person))
  for (const r of current) {
    if (seen.has(r.person)) continue
    if (r.person === survivor && !had.has(survivor)) continue
    restored.push(r)
    seen.add(r.person)
  }
  return restored
}

export async function inTransaction<T>(payload: Payload, user: User, work: (req: PayloadRequest) => Promise<T>): Promise<T> {
  const req = await createLocalReq({ user }, payload)
  const started = await initTransaction(req)
  try {
    const result = await work(req)
    if (started) await commitTransaction(req)
    return result
  } catch (err) {
    if (started) await killTransaction(req)
    throw err
  }
}

/** An item published with newer, unpublished changes has two versions that would both need the change. */
async function refusePending(payload: Payload, req: PayloadRequest, items: Item[], action: string) {
  const pending: string[] = []
  for (const item of items) {
    const main = await payload.findByID({ collection: 'items', id: item.id, draft: false, depth: 0, req, overrideAccess: true })
    if (main._status === 'published' && item._status !== 'published') pending.push(item.itemId)
  }
  if (pending.length) throw new APIError(`Publish or discard the pending changes on ${pending.join(', ')} before ${action}.`, 409)
}

export async function mergePeople(
  payload: Payload,
  user: User,
  survivorId: number,
  mergedIds: number[],
): Promise<{ itemsUpdated: number; merged: string[]; snapshot: MergeSnapshot }> {
  if (!canEdit(user)) throw new APIError('Only editors and admins can merge people.', 403)
  return inTransaction(payload, user, (req) => mergePeopleIn(payload, req, user, survivorId, mergedIds))
}

/** The merge itself, inside a transaction the caller owns. */
export async function mergePeopleIn(
  payload: Payload,
  req: PayloadRequest,
  user: User,
  survivorId: number,
  mergedIds: number[],
): Promise<{ itemsUpdated: number; merged: string[]; snapshot: MergeSnapshot }> {
  if (!canEdit(user)) throw new APIError('Only editors and admins can merge people.', 403)
  const merged = new Set(mergedIds.filter((id) => id !== survivorId))
  if (!merged.size) throw new APIError('Choose at least one record to merge into the one you keep.', 400)

  const opts = { req, depth: 0, draft: true, overrideAccess: true } as const
  const find = async (id: number) => {
    const found = await payload.find({ collection: 'people', where: { id: { equals: id } }, limit: 1, ...opts })
    if (!found.docs[0]) throw new APIError('One of these records no longer exists. Reload the page.', 409)
    return found.docs[0] as Person
  }
  const survivor = await find(survivorId)
  const others = await Promise.all([...merged].map(find))
  const mainStatus = async (id: number) =>
    ((await payload.findByID({ collection: 'people', id, draft: false, depth: 0, req, overrideAccess: true })) as Person)._status ?? 'draft'

  // 1. Repoint items, keeping each item's publication state exactly as it was.
  const affected = await payload.find({
    collection: 'items',
    where: { 'people.person': { in: [...merged] } },
    pagination: false,
    ...opts,
  })
  const latest = affected.docs as Item[]
  // Refuse before writing anything: saving one of an item's two versions can publish or discard the other.
  await refusePending(payload, req, latest, 'merging')
  const itemSnapshots = latest.map((item) => ({ id: item.id, before: plainRows(item.people) }))
  for (const item of latest) {
    // Saved as the main document, with its status passed through unchanged: a draft-only save would
    // leave the main row pointing at a record this merge then deletes.
    await payload.update({
      collection: 'items',
      id: item.id,
      data: { people: remapRows(item.people ?? [], merged, survivorId), _status: item._status ?? 'draft' },
      req,
      depth: 0,
      overrideAccess: true,
      // Housekeeping: it keeps a published item published without publishing anything new, and it is
      // not an approval of the item's content (hooks/items.ts publishGate and stampApproval).
      context: { housekeeping: true },
    })
  }

  // 2. Fold the merged records into the survivor.
  const names = new Set<string>()
  for (const p of [survivor, ...others]) {
    for (const a of p.aliases ?? []) names.add(a.value)
    names.add(p.name)
  }
  names.delete(survivor.name)
  const duplicates = new Set<number>()
  for (const p of [survivor, ...others]) for (const d of ids(p.possibleDuplicates)) duplicates.add(d)
  for (const id of [survivorId, ...merged]) duplicates.delete(id)
  const now = new Date().toISOString()
  const mergedFrom = [
    ...plainMergedFrom(survivor.mergedFrom),
    ...others.flatMap((p) => [{ name: p.name, importKey: p.importKey ?? null, mergedAt: now, mergedBy: user.id }, ...plainMergedFrom(p.mergedFrom)]),
  ]
  const withBio = others.filter((p) => p.bio)
  const after = {
    aliases: [...names].sort(),
    needsReview: [survivor, ...others].some((p) => p.needsReview),
    dates: survivor.dates || others.find((p) => p.dates)?.dates || null,
    bio: survivor.bio ?? (withBio.length === 1 ? withBio[0].bio : survivor.bio) ?? null,
  }
  await payload.update({
    collection: 'people',
    id: survivorId,
    data: {
      aliases: after.aliases.map((value) => ({ value })),
      possibleDuplicates: [...duplicates],
      mergedFrom,
      needsReview: after.needsReview,
      dates: after.dates,
      bio: after.bio,
    },
    draft: survivor._status !== 'published',
    req,
    depth: 0,
    overrideAccess: true,
  })

  // 3. Anyone else who listed a merged record as a possible duplicate now points at the survivor.
  const pointing = await payload.find({
    collection: 'people',
    where: { possibleDuplicates: { in: [...merged] } },
    pagination: false,
    ...opts,
  })
  const pointingSnapshots: MergeSnapshot['pointing'] = []
  for (const p of pointing.docs as Person[]) {
    if (p.id === survivorId || merged.has(p.id)) continue
    pointingSnapshots.push({ id: p.id, before: ids(p.possibleDuplicates) })
    const next = new Set(ids(p.possibleDuplicates).map((id) => (merged.has(id) ? survivorId : id)))
    next.delete(p.id)
    await payload.update({ collection: 'people', id: p.id, data: { possibleDuplicates: [...next] }, req, depth: 0, overrideAccess: true })
  }

  // 4. Remove the merged records, keeping a copy of each for undo.
  const removed: PersonCopy[] = []
  for (const p of others) {
    removed.push({
      id: p.id,
      name: p.name,
      slug: p.slug ?? null,
      kind: p.kind,
      dates: p.dates ?? null,
      bio: p.bio ?? null,
      aliases: (p.aliases ?? []).map((a) => a.value),
      possibleDuplicates: ids(p.possibleDuplicates),
      public: p.public ?? false,
      importKey: p.importKey ?? null,
      mergedFrom: plainMergedFrom(p.mergedFrom),
      needsReview: p.needsReview ?? false,
      status: (await mainStatus(p.id)) as 'draft' | 'published',
    })
  }
  for (const id of merged) await payload.delete({ collection: 'people', id, req, overrideAccess: true })

  const snapshot: MergeSnapshot = {
    mergedAt: now,
    survivorId,
    survivorBefore: {
      aliases: (survivor.aliases ?? []).map((a) => a.value),
      possibleDuplicates: ids(survivor.possibleDuplicates),
      mergedFromCount: (survivor.mergedFrom ?? []).length,
      needsReview: !!survivor.needsReview,
      dates: survivor.dates ?? null,
      bio: survivor.bio ?? null,
    },
    survivorAfter: { ...after, mergedFromCount: mergedFrom.length },
    removed,
    items: itemSnapshots,
    pointing: pointingSnapshots,
  }
  return { itemsUpdated: affected.totalDocs, merged: others.map((p) => p.name), snapshot }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * Undo a merge from its snapshot, inside a transaction the caller owns. Refuses when a later merge
 * went into the same survivor (undo that one first), or when an item has unpublished changes on a
 * published version. Edits made to the survivor since the merge are kept where they do not clash.
 */
export async function undoMergeIn(payload: Payload, req: PayloadRequest, user: User, snap: MergeSnapshot): Promise<{ restored: string[]; itemsUpdated: number }> {
  if (!canEdit(user)) throw new APIError('Only editors and admins can undo a merge.', 403)
  const opts = { req, depth: 0, draft: true, overrideAccess: true } as const
  const found = await payload.find({ collection: 'people', where: { id: { equals: snap.survivorId } }, limit: 1, ...opts })
  const survivor = found.docs[0] as Person | undefined
  if (!survivor) throw new APIError('The record this merge kept no longer exists, so the merge cannot be undone.', 409)
  if ((survivor.mergedFrom ?? []).length !== snap.survivorAfter.mergedFromCount) {
    throw new APIError(`Another merge into ${survivor.name} came after this one. Undo that one first.`, 409)
  }
  const items = (
    await payload.find({ collection: 'items', where: { id: { in: snap.items.map((i) => i.id) } }, pagination: false, ...opts })
  ).docs as Item[]
  await refusePending(payload, req, items, 'undoing this merge')

  // 1. Take what the merge added off the survivor.
  const added = new Set(snap.survivorAfter.aliases.filter((a) => !snap.survivorBefore.aliases.includes(a)))
  const removedIds = new Set(snap.removed.map((r) => r.id))
  await payload.update({
    collection: 'people',
    id: survivor.id,
    data: {
      aliases: (survivor.aliases ?? []).filter((a) => !added.has(a.value)).map((a) => ({ value: a.value })),
      mergedFrom: plainMergedFrom(survivor.mergedFrom).slice(0, snap.survivorBefore.mergedFromCount),
      needsReview: same(survivor.needsReview ?? false, snap.survivorAfter.needsReview) ? snap.survivorBefore.needsReview : survivor.needsReview,
      dates: same(survivor.dates ?? null, snap.survivorAfter.dates) ? snap.survivorBefore.dates : survivor.dates,
      bio: same(survivor.bio ?? null, snap.survivorAfter.bio) ? snap.survivorBefore.bio : survivor.bio,
    },
    draft: survivor._status !== 'published',
    req,
    depth: 0,
    overrideAccess: true,
  })

  // 2. Recreate the merged records (new ids, old names, addresses and import keys).
  const newId = new Map<number, number>()
  for (const r of snap.removed) {
    const doc = await payload.create({
      collection: 'people',
      data: {
        name: r.name,
        slug: r.slug ?? undefined,
        kind: r.kind,
        dates: r.dates ?? undefined,
        bio: r.bio ?? undefined,
        aliases: r.aliases.map((value) => ({ value })),
        public: r.public ?? false,
        importKey: r.importKey ?? undefined,
        mergedFrom: r.mergedFrom,
        needsReview: r.needsReview ?? false,
        _status: r.status,
      },
      draft: r.status !== 'published',
      req,
      depth: 0,
      overrideAccess: true,
    })
    newId.set(r.id, doc.id)
  }
  const mapIds = (list: number[]) => list.map((id) => newId.get(id) ?? id)
  for (const r of snap.removed) {
    if (!r.possibleDuplicates.length) continue
    await payload.update({
      collection: 'people',
      id: newId.get(r.id)!,
      data: { possibleDuplicates: mapIds(r.possibleDuplicates).filter((id) => id !== newId.get(r.id)) },
      req,
      depth: 0,
      overrideAccess: true,
    })
  }
  // The survivor lists the restored records again where it listed them, or they listed each other.
  const survivorDups = new Set([...ids(survivor.possibleDuplicates).filter((id) => !removedIds.has(id)), ...mapIds(snap.survivorBefore.possibleDuplicates)])
  survivorDups.delete(survivor.id)
  await payload.update({ collection: 'people', id: survivor.id, data: { possibleDuplicates: [...survivorDups] }, req, depth: 0, overrideAccess: true })

  // 3. Point each item back at the records it named before.
  const byId = new Map(items.map((i) => [i.id, i]))
  for (const s of snap.items) {
    const item = byId.get(s.id)
    if (!item) continue
    await payload.update({
      collection: 'items',
      id: item.id,
      data: { people: restoreRows(s.before, plainRows(item.people), survivor.id, newId), _status: item._status ?? 'draft' },
      req,
      depth: 0,
      overrideAccess: true,
      context: { housekeeping: true },
    })
  }

  // 4. Whoever listed a merged record as a possible duplicate lists its copy again.
  for (const s of snap.pointing) {
    const cur = await payload.find({ collection: 'people', where: { id: { equals: s.id } }, limit: 1, ...opts })
    const p = cur.docs[0] as Person | undefined
    if (!p) continue
    const hadSurvivor = s.before.includes(survivor.id)
    const next = new Set([...ids(p.possibleDuplicates).filter((id) => hadSurvivor || id !== survivor.id), ...mapIds(s.before)])
    next.delete(p.id)
    await payload.update({ collection: 'people', id: p.id, data: { possibleDuplicates: [...next] }, req, depth: 0, overrideAccess: true })
  }

  return { restored: snap.removed.map((r) => r.name), itemsUpdated: items.length }
}

/** An editor decided these are different people: stop proposing them as duplicates of each other. */
export async function markNotDuplicates(payload: Payload, user: User, idList: number[]): Promise<DifferentSnapshot> {
  if (!canEdit(user)) throw new APIError('Only editors and admins can review duplicates.', 403)
  return inTransaction(payload, user, (req) => markNotDuplicatesIn(payload, req, user, idList))
}

export async function markNotDuplicatesIn(payload: Payload, req: PayloadRequest, user: User, idList: number[]): Promise<DifferentSnapshot> {
  if (!canEdit(user)) throw new APIError('Only editors and admins can review duplicates.', 403)
  const set = new Set(idList)
  if (set.size < 2) throw new APIError('Choose at least two records.', 400)
  const snapshot: DifferentSnapshot = { people: [] }
  for (const id of set) {
    const p = (await payload.findByID({ collection: 'people', id, req, depth: 0, draft: true, overrideAccess: true })) as Person
    const before = ids(p.possibleDuplicates)
    snapshot.people.push({ id, before })
    await payload.update({ collection: 'people', id, data: { possibleDuplicates: before.filter((d) => !set.has(d)) }, req, depth: 0, overrideAccess: true })
  }
  return snapshot
}

/** Undo "different people": they are proposed as possible duplicates again. */
export async function undoDifferentIn(payload: Payload, req: PayloadRequest, user: User, snap: DifferentSnapshot): Promise<void> {
  if (!canEdit(user)) throw new APIError('Only editors and admins can undo a decision.', 403)
  for (const s of snap.people) {
    const found = await payload.find({ collection: 'people', where: { id: { equals: s.id } }, limit: 1, req, depth: 0, draft: true, overrideAccess: true })
    const p = found.docs[0] as Person | undefined
    if (!p) continue
    const next = new Set([...ids(p.possibleDuplicates), ...s.before])
    next.delete(p.id)
    await payload.update({ collection: 'people', id: p.id, data: { possibleDuplicates: [...next] }, req, depth: 0, overrideAccess: true })
  }
}
