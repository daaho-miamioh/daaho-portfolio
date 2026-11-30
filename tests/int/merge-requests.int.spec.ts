import config from '@/payload.config'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { mergePeople } from '@/lib/mergePeople'
import { approve, decline, propose, undo } from '@/lib/mergeRequests'
import type { Item, MergeRequest, Person, User } from '@/payload-types'

/**
 * Duplicate people with a review step (2026-11-30): a contributor proposes, a different editor
 * approves or declines, and an approved decision can be undone. Throwaway records only.
 */
let payload: Payload
const stamp = Date.now()
const made = { users: [] as number[], people: [] as number[], items: [] as number[], requests: [] as number[] }
let editor: User
let editor2: User
let contributor: User

async function user(role: 'admin' | 'editor' | 'contributor', tag = '') {
  const doc = await payload.create({
    collection: 'users',
    data: { email: `${role}${tag}-r${stamp}@test.invalid`, password: `pw-${stamp}-${role}${tag}`, name: `Test ${role}${tag}`, role },
  })
  made.users.push(doc.id)
  return doc as User
}
async function person(name: string, extra: Partial<Person> = {}) {
  const doc = await payload.create({
    collection: 'people',
    data: { name: `${name} ${stamp}`, kind: 'person', importKey: `${name.toLowerCase()}-r${stamp}`, _status: 'published', ...extra },
  })
  made.people.push(doc.id)
  return doc as Person
}
async function item(people: { person: number; role: 'creator' | 'correspondent' | 'contributor' }[]) {
  const doc = await payload.create({
    collection: 'items',
    draft: true,
    data: { itemId: `R-${stamp}-${made.items.length}`, title: 'Merge request test', people, _status: 'draft' },
  })
  made.items.push(doc.id)
  return doc as Item
}
const reload = (id: number) => payload.findByID({ collection: 'items', id, draft: true, depth: 0 }) as Promise<Item>
const getPerson = async (id: number) =>
  (await payload.find({ collection: 'people', where: { id: { equals: id } }, draft: true, depth: 0 })).docs[0] as Person | undefined
const byName = async (name: string) =>
  (await payload.find({ collection: 'people', where: { name: { equals: name } }, draft: true, depth: 0 })).docs as Person[]
const requests = async () =>
  (await payload.find({ collection: 'merge-requests', where: { createdAt: { greater_than: new Date(stamp - 1000).toISOString() } }, sort: '-createdAt', depth: 0, pagination: false }))
    .docs as MergeRequest[]
const latestRequest = async () => (await requests())[0]

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await user('admin')
  editor = await user('editor')
  editor2 = await user('editor', '2')
  contributor = await user('contributor')
})

afterAll(async () => {
  for (const r of await requests()) await payload.delete({ collection: 'merge-requests', id: r.id }).catch(() => {})
  for (const id of made.items) await payload.delete({ collection: 'items', id }).catch(() => {})
  const left = await payload.find({ collection: 'people', where: { name: { like: String(stamp) } }, draft: true, pagination: false, depth: 0 })
  for (const p of left.docs) await payload.delete({ collection: 'people', id: p.id }).catch(() => {})
  for (const id of made.users) await payload.delete({ collection: 'users', id })
})

describe('a contributor proposes, an editor decides', () => {
  it('asks the contributor why, and changes nothing until an editor approves', async () => {
    const keep = await person('Huang, Chin-Wu')
    const gone = await person('Huang, C. W.', { aliases: [{ value: 'C. W. Huang' }] })
    const it1 = await item([{ person: gone.id, role: 'creator' }])

    await expect(propose(payload, contributor, { kind: 'merge', keep: keep.id, people: [gone.id], evidence: '' })).rejects.toThrow(/Say why/)
    const r = await propose(payload, contributor, { kind: 'merge', keep: keep.id, people: [gone.id], evidence: 'Both sign the 1936 letters from Oxford.' })
    expect(r.status).toBe('pending')
    expect(await getPerson(gone.id)).toBeDefined()
    expect((await reload(it1.id)).people).toEqual([expect.objectContaining({ person: gone.id })])

    const req = await latestRequest()
    expect(req).toMatchObject({ status: 'pending', kind: 'merge', proposedBy: contributor.id })
    expect(req.summary).toContain('Huang, Chin-Wu')

    // A contributor cannot approve, not even someone else's proposal.
    await expect(approve(payload, contributor, req.id)).rejects.toThrow(/editors and admins/)

    const message = await approve(payload, editor, req.id, 'Checked the letters.')
    expect(message).toMatch(/Merged/)
    expect(await getPerson(gone.id)).toBeUndefined()
    expect((await reload(it1.id)).people).toEqual([expect.objectContaining({ person: keep.id })])
    const kept = (await getPerson(keep.id))!
    expect(kept.aliases?.map((a) => a.value)).toEqual(expect.arrayContaining([`Huang, C. W. ${stamp}`, 'C. W. Huang']))
    expect(await latestRequest()).toMatchObject({ status: 'approved', decidedBy: editor.id, decisionNote: 'Checked the letters.' })
  })

  it('does not let an editor approve a proposal they made', async () => {
    const a = await person('Self, A.')
    const b = await person('Self, Abe')
    const doc = await payload.create({
      collection: 'merge-requests',
      data: { summary: 'test', kind: 'merge', keep: a.id, people: [b.id], status: 'pending', proposedBy: editor.id, proposal: { keep: a.id, people: [b.id] } },
      overrideAccess: true,
    })
    await expect(approve(payload, editor, doc.id)).rejects.toThrow(/someone other/i)
    expect(await getPerson(b.id)).toBeDefined()
    expect(await approve(payload, editor2, doc.id)).toMatch(/Merged/)
  })

  it('declines without changing anything', async () => {
    const a = await person('Upham, A. H.')
    const mrs = await person('Upham, Mrs.')
    await propose(payload, contributor, { kind: 'merge', keep: a.id, people: [mrs.id], evidence: 'Same surname, same letters.' })
    const req = await latestRequest()
    await decline(payload, editor, req.id, 'Mrs. Upham is his wife.')
    expect(await getPerson(mrs.id)).toBeDefined()
    expect(await latestRequest()).toMatchObject({ status: 'declined', decisionNote: 'Mrs. Upham is his wife.' })
    await expect(approve(payload, editor, req.id)).rejects.toThrow(/already been decided/)
  })
})

describe('undo', () => {
  it("restores the merged records, each item's links, the survivor's spellings and the duplicate links", async () => {
    const keep = await person('Hasegawa, Koichi', { aliases: [{ value: 'K. Hasegawa' }] })
    const gone = await person('Hasegawa, K.', { aliases: [{ value: 'Hasegawa, Kiyoshi' }], dates: '1910–1990' })
    const other = await person('Hasegawa, Teiichi', { possibleDuplicates: [gone.id] })
    await payload.update({ collection: 'people', id: keep.id, data: { possibleDuplicates: [gone.id] } })
    const both = await item([{ person: gone.id, role: 'creator' }, { person: keep.id, role: 'correspondent' }])
    const onlyGone = await item([{ person: gone.id, role: 'contributor' }])

    // An editor's own merge takes effect at once and is logged, approved, for undo.
    const r = await propose(payload, editor, { kind: 'merge', keep: keep.id, people: [gone.id] })
    expect(r.status).toBe('approved')
    const req = await latestRequest()
    expect(req).toMatchObject({ status: 'approved', proposedBy: editor.id, decidedBy: editor.id })
    expect((await reload(both.id)).people).toEqual([expect.objectContaining({ person: keep.id, role: 'creator' })])

    expect(await undo(payload, editor, req.id)).toMatch(/restored/)
    const [copy] = await byName(`Hasegawa, K. ${stamp}`)
    expect(copy).toBeDefined()
    expect(copy).toMatchObject({ importKey: `hasegawa, k.-r${stamp}`, dates: '1910–1990', _status: 'published' })
    expect(copy.aliases?.map((a) => a.value)).toEqual(['Hasegawa, Kiyoshi'])
    expect(copy.slug).toBe(gone.slug)

    expect((await reload(both.id)).people).toEqual([
      expect.objectContaining({ person: copy.id, role: 'creator' }),
      expect.objectContaining({ person: keep.id, role: 'correspondent' }),
    ])
    expect((await reload(onlyGone.id)).people).toEqual([expect.objectContaining({ person: copy.id, role: 'contributor' })])

    const k = (await getPerson(keep.id))!
    expect(k.aliases?.map((a) => a.value)).toEqual(['K. Hasegawa'])
    expect(k.mergedFrom ?? []).toEqual([])
    expect(k.possibleDuplicates).toEqual([copy.id])
    const o = (await getPerson(other.id))!
    expect(o.possibleDuplicates).toEqual([copy.id])
    expect(await latestRequest()).toMatchObject({ status: 'undone', undoneBy: editor.id })
    await expect(undo(payload, editor, req.id)).rejects.toThrow(/Only an approved/)
  })

  it('refuses to undo a merge when a later merge went into the same record', async () => {
    const keep = await person('Ito, Chonosuke')
    const first = await person('Ito, C.')
    const second = await person('Ito, Chono')
    await propose(payload, editor, { kind: 'merge', keep: keep.id, people: [first.id] })
    const earlier = await latestRequest()
    await mergePeople(payload, editor, keep.id, [second.id])
    await expect(undo(payload, editor, earlier.id)).rejects.toThrow(/came after this one/)
    expect(await byName(`Ito, C. ${stamp}`)).toEqual([])
  })

  it('undoes "different people", so they are proposed as possible duplicates again', async () => {
    const a = await person('Rama V')
    const b = await person('Rama VI', { possibleDuplicates: [a.id] })
    await payload.update({ collection: 'people', id: a.id, data: { possibleDuplicates: [b.id] } })
    await propose(payload, contributor, { kind: 'different', keep: a.id, people: [b.id], evidence: 'Different reigns, different dates.' })
    const req = await latestRequest()
    expect(req.kind).toBe('different')
    await approve(payload, editor, req.id)
    expect((await getPerson(a.id))!.possibleDuplicates ?? []).toEqual([])
    await undo(payload, editor, req.id)
    expect((await getPerson(a.id))!.possibleDuplicates).toEqual([b.id])
    expect((await getPerson(b.id))!.possibleDuplicates).toEqual([a.id])
  })
})
