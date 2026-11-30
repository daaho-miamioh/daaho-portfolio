import config from '@/payload.config'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { approveItem } from '@/lib/approvals'
import { mergePeople } from '@/lib/mergePeople'
import type { Item, User } from '@/payload-types'

/**
 * The student-worker review step (2026-11-30): a contributor's save waits for an editor; an editor
 * approves and publishes it and is recorded as the approver. Throwaway records only.
 */
let payload: Payload
const stamp = Date.now()
const made = { users: [] as number[], items: [] as number[], people: [] as number[] }
let editor: User
let contributor: User

const ALL_CHECKED = { titleChecked: true, descriptionChecked: true, transcriptChecked: true, linksChecked: true }

async function user(role: 'admin' | 'editor' | 'contributor') {
  const doc = await payload.create({
    collection: 'users',
    data: { email: `${role}-a${stamp}@test.invalid`, password: `pw-${stamp}-${role}`, name: `Test ${role}`, role },
  })
  made.users.push(doc.id)
  return doc as User
}
async function publishedItem(extra: Record<string, unknown> = {}) {
  const doc = await payload.create({
    collection: 'items',
    data: { itemId: `AP-${stamp}-${made.items.length}`, title: 'Approval test', transcript: 'Dear Sir, I recieve your letter.', rights: 'In copyright', review: ALL_CHECKED, _status: 'published', ...extra } as never,
  })
  made.items.push(doc.id)
  return doc as Item
}
const main = (id: number) => payload.findByID({ collection: 'items', id, depth: 0, draft: false, overrideAccess: true }) as Promise<Item>
const latest = (id: number) => payload.findByID({ collection: 'items', id, depth: 0, draft: true, overrideAccess: true }) as Promise<Item>
const idOf = (v: unknown) => (typeof v === 'object' && v ? (v as { id: number }).id : v)

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await user('admin')
  editor = await user('editor')
  contributor = await user('contributor')
})

afterAll(async () => {
  for (const id of made.items) await payload.delete({ collection: 'items', id, overrideAccess: true }).catch(() => {})
  for (const id of made.people) await payload.delete({ collection: 'people', id, overrideAccess: true }).catch(() => {})
  for (const id of made.users) await payload.delete({ collection: 'users', id, overrideAccess: true })
})

describe('a student worker checks, an editor approves and publishes', () => {
  it("puts a contributor's save in the queue and keeps the public version as it was", async () => {
    const it1 = await publishedItem()
    await payload.update({ collection: 'items', id: it1.id, data: { transcript: 'Dear Sir, I recieve [receive] your letter.' }, draft: true, user: contributor, overrideAccess: false })
    expect((await latest(it1.id)).review?.awaitingApproval).toBe(true)
    expect((await main(it1.id)).transcript).toBe('Dear Sir, I recieve your letter.')
    await expect(
      payload.update({ collection: 'items', id: it1.id, data: { _status: 'published' }, user: contributor, overrideAccess: false }),
    ).rejects.toThrow(/cannot publish/)

    expect(await approveItem(payload, editor, it1.id, 'publish')).toMatch(/Approved and published/)
    const now = await main(it1.id)
    expect(now._status).toBe('published')
    expect(now.transcript).toBe('Dear Sir, I recieve [receive] your letter.')
    expect(now.review?.awaitingApproval).toBe(false)
    expect(idOf(now.review?.approvedBy)).toBe(editor.id)
    expect(now.review?.approvedAt).toBeTruthy()
    await expect(approveItem(payload, editor, it1.id, 'publish')).rejects.toThrow(/not waiting/)
  })

  it('never publishes an unpublished item from the queue; it records the approval and keeps the draft', async () => {
    const doc = await payload.create({
      collection: 'items',
      draft: true,
      data: { itemId: `AP-${stamp}-draft`, title: 'Draft on hold', transcript: 'Text.', _status: 'draft' } as never,
    })
    made.items.push(doc.id)
    await payload.update({ collection: 'items', id: doc.id, data: { transcript: 'Text, checked.' }, draft: true, user: contributor, overrideAccess: false })
    await expect(approveItem(payload, editor, doc.id, 'publish')).rejects.toThrow(/never been published/)
    expect(await approveItem(payload, editor, doc.id, 'approve')).toMatch(/stays unpublished/)
    const after = await latest(doc.id)
    expect(after._status).toBe('draft')
    expect(after.review?.awaitingApproval).toBe(false)
    expect(idOf(after.review?.approvedBy)).toBe(editor.id)
    expect((await main(doc.id))._status).toBe('draft')
  })

  it('does not let anyone set the approver by hand', async () => {
    const it2 = await publishedItem()
    await payload.update({ collection: 'items', id: it2.id, data: { review: { approvedBy: contributor.id } } as never, draft: true, user: editor, overrideAccess: false })
    expect(idOf((await latest(it2.id)).review?.approvedBy) ?? null).not.toBe(contributor.id)
  })

  it('does not count a merge of people as an approval of the items it touches', async () => {
    const keep = await payload.create({ collection: 'people', data: { name: `Keep ${stamp}`, kind: 'person', importKey: `keep-a${stamp}`, _status: 'published' } })
    const gone = await payload.create({ collection: 'people', data: { name: `Gone ${stamp}`, kind: 'person', importKey: `gone-a${stamp}`, _status: 'published' } })
    made.people.push(keep.id, gone.id)
    const it3 = await publishedItem({ people: [{ person: gone.id, role: 'creator' }] })
    const before = (await main(it3.id)).review?.approvedBy
    await mergePeople(payload, editor, keep.id, [gone.id])
    const after = await main(it3.id)
    expect(after._status).toBe('published')
    expect(idOf(after.review?.approvedBy) ?? null).toBe(idOf(before) ?? null)
  })
})
