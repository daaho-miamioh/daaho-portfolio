import type { CollectionConfig } from 'payload'

import { admins, loggedIn } from '@/access/roles'

/**
 * Places in an item's transcript a person should look at closely: where a second AI reading of the
 * scans disagrees with the transcript, or where the transcript disagrees with the item's own catalog
 * record (its date, a catalogued name). The metadata pipeline finds them (scripts/second_reading.py
 * marks) and `pnpm import:checks` brings them here, one record per item.
 *
 * Signed-in staff see them as marks on the item page while they check the transcript against the
 * scans; the public never sees them. Once the transcript is ticked as checked the marks are no longer
 * shown, and a mark whose words have been corrected is not shown either (lib/checkMarks.ts). Neither
 * reading is the answer: the scan is.
 */
export const TranscriptChecks: CollectionConfig = {
  slug: 'transcript-checks',
  labels: { singular: 'Places to check', plural: 'Places to check' },
  admin: {
    useAsTitle: 'source',
    group: 'Review',
    defaultColumns: ['item', 'count', 'madeAt'],
    description:
      'Where a second AI reading or the catalog record disagrees with a transcript. Shown to signed-in staff as marks on the item page until the transcript is checked. Imported from the pipeline; not edited here.',
  },
  access: { read: loggedIn, create: admins, update: admins, delete: admins },
  fields: [
    { name: 'item', type: 'relationship', relationTo: 'items', unique: true, index: true, admin: { readOnly: true } },
    { name: 'source', type: 'text', admin: { readOnly: true, description: 'What found these places.' } },
    { name: 'madeAt', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'count', type: 'number', admin: { readOnly: true, position: 'sidebar', description: 'Places when imported.' } },
    // [{ quote, prefix, suffix, start, note, source, kind }], anchored like annotations (lib/anchors.ts).
    { name: 'marks', type: 'json', admin: { hidden: true } },
  ],
}
