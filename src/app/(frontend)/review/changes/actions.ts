'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { approveItem } from '@/lib/approvals'
import { getViewer } from '@/lib/viewer'
import type { User } from '@/payload-types'

/** Approve a student worker's changes to one item: publish them, or (for an item never published) approve and keep it a draft. */
export async function approveChange(formData: FormData) {
  const { payload, user } = await getViewer()
  const id = Number(formData.get('id'))
  const intent = formData.get('intent') === 'publish' ? 'publish' : 'approve'
  let message: string
  try {
    message = await approveItem(payload, user as User | null, id, intent)
  } catch (err) {
    message = `Not done: ${err instanceof Error ? err.message : 'unexpected error'}`
  }
  revalidatePath('/review/changes')
  revalidatePath('/items')
  redirect(`/review/changes?status=${encodeURIComponent(message)}`)
}
