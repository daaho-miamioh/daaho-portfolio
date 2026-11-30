import type { CollectionConfig } from 'payload'

import { admins, loggedIn } from '@/access/roles'

const staffOnly = ({ req }: { req: { user?: unknown } }) => !!req.user

/**
 * A decision about possible duplicate people, from the Review duplicates page.
 *
 * A contributor (a student worker) proposes: these records are the same person, keep this name; or
 * these are different people. An editor other than the proposer approves or declines. An editor's
 * own decision is recorded here too, already approved. Every approved merge keeps what it changed
 * (`snapshot`), so an editor can undo it.
 *
 * Records are written through src/lib/mergeRequests.ts, never edited by hand: the admin shows them
 * read only, as the log of who decided what.
 */
export const MergeRequests: CollectionConfig = {
  slug: 'merge-requests',
  labels: { singular: 'Duplicate decision', plural: 'Duplicate decisions' },
  admin: {
    useAsTitle: 'summary',
    group: 'Linked entries',
    defaultColumns: ['summary', 'kind', 'status', 'proposedBy', 'decidedBy', 'createdAt'],
    description:
      'Proposals and decisions from Review duplicates on the website: who proposed, who approved, and what an approved merge changed, so it can be undone there.',
  },
  access: { read: loggedIn, create: () => false, update: () => false, delete: admins },
  fields: [
    { name: 'summary', type: 'text', admin: { readOnly: true } },
    {
      name: 'kind',
      type: 'select',
      required: true,
      options: [
        { label: 'Same person: merge', value: 'merge' },
        { label: 'Different people', value: 'different' },
      ],
      admin: { readOnly: true },
    },
    { name: 'keep', type: 'relationship', relationTo: 'people', admin: { readOnly: true, description: 'The record and name to keep.' } },
    { name: 'people', type: 'relationship', relationTo: 'people', hasMany: true, admin: { readOnly: true } },
    { name: 'evidence', type: 'textarea', admin: { readOnly: true, description: 'Why: the documents or facts that show it.' } },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'pending',
      index: true,
      options: [
        { label: 'Waiting for approval', value: 'pending' },
        { label: 'Approved', value: 'approved' },
        { label: 'Declined', value: 'declined' },
        { label: 'Undone', value: 'undone' },
      ],
      admin: { readOnly: true, position: 'sidebar' },
    },
    { name: 'proposedBy', type: 'relationship', relationTo: 'users', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'users', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decidedAt', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decisionNote', type: 'textarea', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'undoneBy', type: 'relationship', relationTo: 'users', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'undoneAt', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    // The record ids as proposed. The relationships above lose a record once it is merged away; these do not.
    { name: 'proposal', type: 'json', access: { read: staffOnly }, admin: { hidden: true } },
    // What an approved decision changed, record by record, for undo. Never shown.
    { name: 'snapshot', type: 'json', access: { read: staffOnly }, admin: { hidden: true } },
  ],
}
