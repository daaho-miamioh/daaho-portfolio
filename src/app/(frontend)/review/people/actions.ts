'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { approve, decline, propose, undo } from '@/lib/mergeRequests'
import { getViewer } from '@/lib/viewer'
import type { User } from '@/payload-types'

const done = (message: string) => {
  revalidatePath('/review/people')
  revalidatePath('/people')
  redirect(`/review/people?status=${encodeURIComponent(message)}`)
}
const failed = (err: unknown) => `Not done: ${err instanceof Error ? err.message : 'unexpected error'}`

/**
 * One form per group of possible duplicates: keep one record, and either merge the ticked ones into
 * it or mark them as different people. A contributor's choice becomes a proposal for an editor; an
 * editor's takes effect at once. Either way it is logged and can be undone.
 */
export async function reviewCluster(formData: FormData) {
  const { payload, user } = await getViewer()
  const ids = (key: string) => formData.getAll(key).map(Number).filter(Number.isInteger)
  const intent = formData.get('intent')
  const keep = Number(formData.get('keep'))
  let message: string
  try {
    if (intent !== 'merge' && intent !== 'different') throw new Error('Unknown action.')
    const result = await propose(payload, user as User | null, {
      kind: intent,
      keep: Number.isInteger(keep) ? keep : null,
      people: ids('selected'),
      evidence: String(formData.get('evidence') ?? ''),
    })
    message = result.message
  } catch (err) {
    message = failed(err)
  }
  done(message)
}

/** An editor decides a student's proposal, or undoes an earlier decision. */
export async function decideProposal(formData: FormData) {
  const { payload, user } = await getViewer()
  const id = Number(formData.get('id'))
  const intent = formData.get('intent')
  const note = String(formData.get('note') ?? '')
  let message: string
  try {
    if (!Number.isInteger(id)) throw new Error('Unknown proposal.')
    if (intent === 'approve') message = await approve(payload, user as User | null, id, note)
    else if (intent === 'decline') message = await decline(payload, user as User | null, id, note)
    else if (intent === 'undo') message = await undo(payload, user as User | null, id)
    else throw new Error('Unknown action.')
  } catch (err) {
    message = failed(err)
  }
  done(message)
}
