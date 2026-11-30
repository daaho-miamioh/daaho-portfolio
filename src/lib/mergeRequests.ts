import { APIError, type Payload, type PayloadRequest } from 'payload'

import type { MergeRequest, Person, User } from '@/payload-types'

import {
  canEdit,
  inTransaction,
  markNotDuplicatesIn,
  mergePeopleIn,
  undoDifferentIn,
  undoMergeIn,
  type DifferentSnapshot,
  type MergeSnapshot,
} from './mergePeople'

/**
 * Decisions about possible duplicate people, with the review step the project asked for
 * (2026-11-30): a student worker (contributor) proposes, an editor other than the proposer approves
 * or declines, and an approved decision can be undone. An editor's own decision takes effect at
 * once and is logged the same way, so it can be undone too.
 */

export type Proposal = { kind: 'merge' | 'different'; keep?: number | null; people: number[]; evidence?: string | null }
type Stored = { keep: number | null; people: number[] }

export const EVIDENCE_MIN = 10

const idOf = (v: number | { id: number } | null | undefined) => (typeof v === 'object' && v ? v.id : v ?? undefined)

async function names(payload: Payload, req: PayloadRequest | undefined, list: number[]): Promise<Map<number, string>> {
  if (!list.length) return new Map()
  const found = await payload.find({ collection: 'people', where: { id: { in: list } }, pagination: false, depth: 0, draft: true, overrideAccess: true, req })
  return new Map((found.docs as Person[]).map((p) => [p.id, p.name]))
}

/** Check a proposal and say in plain words what it would do. */
async function prepare(payload: Payload, req: PayloadRequest | undefined, p: Proposal) {
  const chosenKeep = Number.isInteger(p.keep) ? (p.keep as number) : null
  // For "different people" the kept record is simply one of the group, as on the page.
  const keep = p.kind === 'merge' ? chosenKeep : null
  const ticked = p.kind === 'merge' || chosenKeep === null ? p.people : [chosenKeep, ...p.people]
  const people = [...new Set(ticked.filter(Number.isInteger))].filter((id) => id !== keep)
  if (p.kind === 'merge') {
    if (keep === null) throw new APIError('Choose the record to keep: its name becomes the official name.', 400)
    if (!people.length) throw new APIError('Tick at least one other record that is the same person.', 400)
  } else if (people.length + (keep === null ? 0 : 1) < 2) {
    throw new APIError('Tick at least two records.', 400)
  }
  const all = keep === null ? people : [keep, ...people]
  const named = await names(payload, req, all)
  if (named.size !== all.length) throw new APIError('One of these records no longer exists. Reload the page.', 409)
  const summary =
    p.kind === 'merge'
      ? `Keep "${named.get(keep!)}"; merge ${people.map((id) => `"${named.get(id)}"`).join(', ')}`
      : `Different people: ${all.map((id) => `"${named.get(id)}"`).join(', ')}`
  return { keep, people, all, summary }
}

async function apply(payload: Payload, req: PayloadRequest, user: User, kind: Proposal['kind'], s: Stored) {
  if (kind === 'merge') {
    const { snapshot, merged, itemsUpdated } = await mergePeopleIn(payload, req, user, s.keep!, s.people)
    return { snapshot: snapshot as MergeSnapshot | DifferentSnapshot, message: `Merged ${merged.join('; ')} — ${itemsUpdated} item${itemsUpdated === 1 ? '' : 's'} updated.` }
  }
  const all = s.keep === null ? s.people : [s.keep, ...s.people]
  const snapshot = await markNotDuplicatesIn(payload, req, user, all)
  return { snapshot, message: `Marked ${all.length} records as different people.` }
}

/**
 * Propose a decision. A contributor's proposal waits for an editor; an editor's or admin's own
 * decision is applied at once and logged as approved.
 */
export async function propose(payload: Payload, user: User | null | undefined, p: Proposal): Promise<{ status: 'pending' | 'approved'; message: string }> {
  if (!user) throw new APIError('Sign in to review duplicates.', 401)
  const evidence = (p.evidence ?? '').trim().slice(0, 2000)
  if (!canEdit(user) && evidence.length < EVIDENCE_MIN) {
    throw new APIError('Say why: which documents or facts show this (a sentence is enough).', 400)
  }
  if (!canEdit(user)) {
    const { keep, people, summary } = await prepare(payload, undefined, p)
    await payload.create({
      collection: 'merge-requests',
      data: { summary, kind: p.kind, keep, people, evidence, status: 'pending', proposedBy: user.id, proposal: { keep, people } },
      overrideAccess: true,
    })
    return { status: 'pending', message: 'Proposed. An editor will review it before anything changes.' }
  }
  return inTransaction(payload, user, async (req) => {
    const { keep, people, summary } = await prepare(payload, req, p)
    const { snapshot, message } = await apply(payload, req, user, p.kind, { keep, people })
    const now = new Date().toISOString()
    await payload.create({
      collection: 'merge-requests',
      data: {
        summary,
        kind: p.kind,
        keep,
        people: p.kind === 'merge' ? [] : people,
        evidence: evidence || null,
        status: 'approved',
        proposedBy: user.id,
        decidedBy: user.id,
        decidedAt: now,
        proposal: { keep, people },
        snapshot,
      },
      req,
      overrideAccess: true,
    })
    return { status: 'approved' as const, message }
  })
}

async function load(payload: Payload, req: PayloadRequest | undefined, id: number) {
  const found = await payload.find({ collection: 'merge-requests', where: { id: { equals: id } }, limit: 1, depth: 0, overrideAccess: true, req })
  const doc = found.docs[0] as MergeRequest | undefined
  if (!doc) throw new APIError('That proposal no longer exists. Reload the page.', 404)
  return doc
}

/** Approve a proposal: someone other than the proposer, an editor or admin. */
export async function approve(payload: Payload, user: User | null | undefined, id: number, note?: string | null): Promise<string> {
  if (!user || !canEdit(user)) throw new APIError('Only editors and admins can approve.', 403)
  return inTransaction(payload, user, async (req) => {
    const doc = await load(payload, req, id)
    if (doc.status !== 'pending') throw new APIError('This proposal has already been decided.', 409)
    if (idOf(doc.proposedBy) === user.id) throw new APIError('Someone other than the person who proposed it must approve it.', 403)
    const stored = (doc.proposal ?? {}) as Stored
    const { snapshot, message } = await apply(payload, req, user, doc.kind, { keep: stored.keep ?? null, people: stored.people ?? [] })
    await payload.update({
      collection: 'merge-requests',
      id,
      data: { status: 'approved', decidedBy: user.id, decidedAt: new Date().toISOString(), decisionNote: note?.trim() || null, snapshot },
      req,
      overrideAccess: true,
    })
    return message
  })
}

/** Decline a proposal. Nothing about the people changes. */
export async function decline(payload: Payload, user: User | null | undefined, id: number, note?: string | null): Promise<string> {
  if (!user || !canEdit(user)) throw new APIError('Only editors and admins can decline.', 403)
  const doc = await load(payload, undefined, id)
  if (doc.status !== 'pending') throw new APIError('This proposal has already been decided.', 409)
  await payload.update({
    collection: 'merge-requests',
    id,
    data: { status: 'declined', decidedBy: user.id, decidedAt: new Date().toISOString(), decisionNote: note?.trim() || null },
    overrideAccess: true,
  })
  return 'Declined. Nothing was changed.'
}

/** Undo an approved decision: a merge is taken apart again, or different people become possible duplicates again. */
export async function undo(payload: Payload, user: User | null | undefined, id: number): Promise<string> {
  if (!user || !canEdit(user)) throw new APIError('Only editors and admins can undo.', 403)
  return inTransaction(payload, user, async (req) => {
    const doc = await load(payload, req, id)
    if (doc.status !== 'approved' || !doc.snapshot) throw new APIError('Only an approved decision can be undone.', 409)
    let message: string
    if (doc.kind === 'merge') {
      const { restored, itemsUpdated } = await undoMergeIn(payload, req, user, doc.snapshot as MergeSnapshot)
      message = `Undone: ${restored.join('; ')} restored as separate records — ${itemsUpdated} item${itemsUpdated === 1 ? '' : 's'} updated.`
    } else {
      await undoDifferentIn(payload, req, user, doc.snapshot as DifferentSnapshot)
      message = 'Undone: these records are listed as possible duplicates again.'
    }
    await payload.update({ collection: 'merge-requests', id, data: { status: 'undone', undoneBy: user.id, undoneAt: new Date().toISOString() }, req, overrideAccess: true })
    return message
  })
}
