import { APIError, type Payload } from 'payload'

import type { Item, User } from '@/payload-types'

/**
 * The editors' side of the student-worker review step (decided 2026-11-30): AI drafts, a student
 * checks, an editor approves and publishes.
 *
 * - An item that is already public: "publish" makes the student's latest version public and records
 *   the editor as its approver.
 * - An item never published: only "approve" — recorded, still a draft. Publishing a new item stays a
 *   deliberate step in the admin, so material on hold (rights not cleared, oral histories awaiting
 *   consent) is never published from the queue by mistake.
 */
export async function approveItem(payload: Payload, user: User | null | undefined, id: number, intent: 'publish' | 'approve'): Promise<string> {
  if (!user || (user.role !== 'admin' && user.role !== 'editor')) throw new APIError('Only editors and admins can approve.', 403)
  if (!Number.isInteger(id)) throw new APIError('Unknown item.', 400)
  const latest = (await payload.findByID({ collection: 'items', id, draft: true, depth: 0, overrideAccess: false, user })) as Item
  if (!latest.review?.awaitingApproval) throw new APIError(`${latest.itemId} is not waiting for approval.`, 409)
  const main = (await payload.findByID({ collection: 'items', id, draft: false, depth: 0, overrideAccess: false, user })) as Item
  const wasPublished = main._status === 'published'

  if (intent === 'publish') {
    if (!wasPublished) throw new APIError(`${latest.itemId} has never been published. Approve it here, and publish it from the admin when it is ready.`, 409)
    // The latest version, the student's, becomes the published one; the approval hook records who approved.
    await payload.update({ collection: 'items', id, data: { _status: 'published' }, overrideAccess: false, user })
    return `Approved and published ${latest.itemId}.`
  }
  await payload.update({ collection: 'items', id, data: { review: {} }, draft: true, context: { approve: true }, overrideAccess: false, user })
  return wasPublished
    ? `Approved ${latest.itemId}. The changes are saved but not public yet; publish them from the admin or with "Approve and publish".`
    : `Approved ${latest.itemId}. It stays unpublished.`
}
