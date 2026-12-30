import type { CollectionConfig } from 'payload'
import { validMapDate, validMapDimensions, validMapExtent } from '@/lib/map'

import { editors, loggedIn, publishedOrLoggedIn } from '@/access/roles'
import { slugField } from '@/fields/slug'
import {
  deleteAnnotations,
  deriveDateSort,
  derivePublic,
  hideUnchecked,
  publishGate,
  stampApproval,
  stampChecks,
  stampTranslation,
  syncVisibility,
  syncVisibilityOnDelete,
} from '@/hooks/items'
import { CHECKING_OPTIONS, HOLD_REASONS } from '@/lib/itemStatus'
import { publicOnceChecked, publicOnceTranslated, staffOnly } from '@/lib/publicView'
import { REGIONS } from '@/lib/regions'

export const PERSON_ROLES = [
  { label: 'Creator', value: 'creator' },
  { label: 'Correspondent', value: 'correspondent' },
  { label: 'Interviewee', value: 'interviewee' },
  { label: 'Interviewer', value: 'interviewer' },
  { label: 'Named in document', value: 'contributor' },
] as const

export const FORMATS = [
  { label: 'Document', value: 'document' },
  { label: 'Photograph', value: 'photograph' },
  { label: 'Oral history', value: 'oral_history' },
  { label: 'Audio recording', value: 'audio' },
  { label: 'Video recording', value: 'video' },
] as const

/** Formats that are listened to rather than read: they have a recording, not scans. */
export const RECORDING_FORMATS = new Set<string>(['oral_history', 'audio', 'video'])

export const Items: CollectionConfig = {
  slug: 'items',
  labels: { singular: 'Item', plural: 'Items' },
  admin: {
    useAsTitle: 'title',
    group: 'Content',
    defaultColumns: ['itemId', 'title', 'date', '_status', 'hold', 'review.status'],
    listSearchableFields: ['itemId', 'title', 'transcript', 'translation.text'],
    description:
      'Archival items. Two columns say where each stands: Public? (Not public, Public, or Public with newer edits not public yet) and Checking (Not checked, Partly checked, Fully checked). A public item shows the public only its checked parts. On hold keeps an item from being made public.',
  },
  // Not dateSort: the public may not sort by a date nobody has checked. Pages choose their own order.
  defaultSort: 'itemId',
  versions: { drafts: true, maxPerDoc: 25 },
  access: { read: publishedOrLoggedIn, create: loggedIn, update: loggedIn, delete: editors },
  hooks: {
    beforeChange: [publishGate, stampApproval, stampChecks, stampTranslation, deriveDateSort, derivePublic],
    afterChange: [syncVisibility],
    afterDelete: [syncVisibilityOnDelete],
    afterRead: [hideUnchecked],
    beforeDelete: [deleteAnnotations],
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Description',
          fields: [
            { name: 'title', type: 'text', required: true, access: { read: publicOnceChecked('titleChecked') } },
            {
              name: 'date',
              type: 'text',
              access: { read: publicOnceChecked('titleChecked') },
              validate: validMapDate,
              admin: { description: 'YYYY-MM-DD, YYYY-MM or YYYY; a range with an en dash (1910–1920). Leave empty only if undated, and end the title ", undated".' },
            },
            { name: 'description', type: 'textarea', access: { read: publicOnceChecked('descriptionChecked') } },
            { name: 'rights', type: 'textarea', admin: { description: 'Required before publishing.' } },
          ],
        },
        {
          label: 'Pages',
          fields: [
            {
              name: 'recording',
              type: 'upload',
              relationTo: 'media',
              filterOptions: { mimeType: { like: 'audio/' } },
              admin: {
                condition: (data) => RECORDING_FORMATS.has(data?.format ?? ''),
                description:
                  'The listening copy (MP3) that plays on the item page. Public once the item is published. Keep the lossless master (WAV) on the project Google Drive.',
              },
            },
            {
              name: 'pages',
              type: 'array',
              labels: { singular: 'Page', plural: 'Pages' },
              fields: [
                { name: 'image', type: 'upload', relationTo: 'media', required: true },
                { name: 'label', type: 'text', admin: { description: 'e.g. Recto, Verso, Page 2' } },
              ],
            },
          ],
        },
        {
          label: 'Transcript',
          fields: [
            {
              name: 'transcript',
              type: 'textarea',
              access: { read: publicOnceChecked('transcriptChecked') },
              admin: {
                rows: 30,
                description:
                  'Follows the DAAHO Transcription Policy: [page N] markers, original spelling with [corrections], [illegible], [struck: ...] and [underlined: ...]. The buttons write the last two; the site shows them as real strikethrough and underline.',
                components: {
                  beforeInput: ['/components/admin/TranscriptFormatting#TranscriptFormatButtons'],
                  afterInput: ['/components/admin/TranscriptFormatting#TranscriptFormatPreview'],
                },
              },
            },
          ],
        },
        {
          label: 'Translation',
          description:
            'An English translation of a non-English original. The transcript stays the authoritative text; the translation is shown beside it on the public page, labelled with its status.',
          fields: [
            {
              name: 'translation',
              type: 'group',
              access: { read: publicOnceTranslated },
              label: false,
              fields: [
                {
                  name: 'text',
                  type: 'textarea',
                  label: 'English translation',
                  admin: {
                    rows: 30,
                    description: 'Keep the [page N] markers so readers can match pages with the original.',
                  },
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'status',
                      type: 'select',
                      defaultValue: 'ai',
                      options: [
                        { label: 'AI-generated — not yet verified', value: 'ai' },
                        { label: 'Verified by project staff', value: 'verified' },
                        { label: 'Translated by project staff', value: 'human' },
                      ],
                      admin: { width: '50%', description: 'Choose Verified only after checking it against the original.' },
                    },
                    {
                      name: 'model',
                      type: 'text',
                      label: 'AI model',
                      admin: { width: '50%', condition: (_, s) => s?.status !== 'human', description: 'e.g. Claude Opus 5.5' },
                    },
                    {
                      name: 'translator',
                      type: 'text',
                      label: 'Translated by',
                      admin: { width: '50%', condition: (_, s) => s?.status === 'human', description: 'Name shown on the public page.' },
                    },
                  ],
                },
                {
                  name: 'note',
                  type: 'textarea',
                  label: 'Note for readers',
                  admin: { description: 'Shown with the translation, e.g. how names or terms were rendered. Optional.' },
                },
                {
                  type: 'row',
                  fields: [
                    { name: 'verifiedBy', type: 'relationship', relationTo: 'users', admin: { width: '50%', description: 'Your name when you mark it verified; choose someone else if they verified it.' } },
                    { name: 'verifiedAt', type: 'date', admin: { readOnly: true, width: '50%' } },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Annotations',
          description: 'Notes on passages of the transcript. Each is public only after someone other than its author approves it.',
          fields: [
            {
              name: 'annotator',
              type: 'ui',
              admin: { components: { Field: '/components/admin/TranscriptAnnotator#TranscriptAnnotator' } },
            },
          ],
        },
        {
          label: 'Links',
          fields: [
            {
              name: 'people',
              type: 'array',
              labels: { singular: 'Person', plural: 'People' },
              fields: [
                { name: 'person', type: 'relationship', relationTo: 'people', required: true },
                { name: 'role', type: 'select', required: true, options: [...PERSON_ROLES] },
              ],
            },
            { name: 'places', type: 'relationship', relationTo: 'places', hasMany: true },
            { name: 'subjects', type: 'relationship', relationTo: 'subjects', hasMany: true },
            { name: 'genres', label: 'Genre', type: 'relationship', relationTo: 'genres', hasMany: true },
          ],
        },
        {
          label: 'Context',
          description: 'Historical contexts shown beside this item. They are context for the period, not a claim that the item mentions them.',
          fields: [
            {
              name: 'regions',
              type: 'select',
              hasMany: true,
              options: REGIONS.map((r) => ({ label: r, value: r })),
              admin: { description: 'Countries this item concerns. Set from its title, description and places on import; correct it here.' },
            },
            {
              name: 'contextEvents',
              type: 'relationship',
              relationTo: 'events',
              hasMany: true,
              label: 'Pinned historical contexts',
              admin: { description: 'Always shown, first. Only published ones appear publicly.' },
            },
            {
              name: 'hideAutoContext',
              type: 'checkbox',
              label: 'Show only pinned historical contexts',
              admin: { description: 'Turn off historical contexts matched automatically by year and region.' },
            },
          ],
        },
        {
          label: 'Archival',
          description: 'The library catalog record, written by people and always public. The pipeline cannot know these.',
          fields: [
            {
              name: 'archival',
              type: 'group',
              fields: [
                { name: 'creator', type: 'text', admin: { description: 'As in the catalog record, e.g. Shriver, Phillip R.' } },
                { name: 'digitalCollection', type: 'text', admin: { description: 'e.g. Asian American Experience at Miami University' } },
                {
                  type: 'row',
                  fields: [
                    { name: 'type', type: 'text', admin: { description: 'e.g. Text, Still image' } },
                    { name: 'theme', type: 'text' },
                  ],
                },
                {
                  type: 'row',
                  fields: [
                    { name: 'extent', type: 'text', validate: validMapExtent, admin: { description: 'A number and a unit: 1 page, 2 pages, 25 minutes' } },
                    { name: 'dimensions', type: 'text', validate: validMapDimensions, admin: { description: 'Height x width: 28 cm x 21.5 cm' } },
                  ],
                },
                { name: 'repository', type: 'text' },
                { name: 'collection', type: 'text', label: 'Archival collection', admin: { description: "As in the holder's catalog, e.g. President, Alfred Horatio Upham, Office Files, 1937-38" } },
                { name: 'series', type: 'text' },
                { type: 'row', fields: [{ name: 'box', type: 'text' }, { name: 'folder', type: 'text' }] },
                { type: 'row', fields: [{ name: 'shelf', type: 'text' }, { name: 'callNumber', type: 'text' }] },
                {
                  name: 'url',
                  type: 'text',
                  label: 'Original online',
                  validate: (v: string | null | undefined) => !v || /^https?:\/\/\S+$/.test(v) || 'A full web address, starting https://',
                  admin: {
                    description:
                      'For an item held and shown by another institution: its page there. The item page links to it as the place to see or hear the original, and we keep no copy of the file.',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'hold',
      type: 'select',
      label: 'On hold',
      options: [...HOLD_REASONS],
      access: { read: staffOnly },
      admin: {
        position: 'sidebar',
        description: 'Keeps the item from being made public, and says why. Clear it once the reason is resolved. If the item is already public, also choose Make not public.',
      },
    },
    {
      name: 'holdNote',
      type: 'text',
      label: 'About the hold',
      access: { read: staffOnly },
      admin: { position: 'sidebar', condition: (data) => !!data?.hold, description: 'Who decided, and what would lift it. Staff only.' },
    },
    {
      name: 'itemId',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      label: 'Item ID',
      admin: { position: 'sidebar', description: 'Pipeline identifier, e.g. AAMU-0001.' },
    },
    slugField('itemId'),
    {
      name: 'format',
      type: 'select',
      required: true,
      defaultValue: 'document',
      options: [...FORMATS],
      admin: { position: 'sidebar', description: 'Shown on the item page and its card.' },
    },
    {
      name: 'set',
      type: 'relationship',
      relationTo: 'sets',
      label: 'Collection',
      admin: { position: 'sidebar', description: 'The collection on this site it belongs to, by where it comes from.' },
    },
    { name: 'dateSort', type: 'date', index: true, access: { read: publicOnceChecked('titleChecked') }, admin: { position: 'sidebar', readOnly: true } },
    { name: 'language', type: 'text', admin: { position: 'sidebar' } },
    {
      name: 'review',
      type: 'group',
      label: 'Checked by staff',
      admin: {
        position: 'sidebar',
        description: 'Only checked parts are shown to the public. Everything stays visible to signed-in staff.',
      },
      fields: [
        { name: 'titleChecked', type: 'checkbox', label: 'Title and date checked' },
        { name: 'descriptionChecked', type: 'checkbox', label: 'Description checked' },
        { name: 'transcriptChecked', type: 'checkbox', label: 'Transcript checked' },
        { name: 'linksChecked', type: 'checkbox', label: 'People, places and subjects checked' },
        {
          name: 'byPeople',
          type: 'select',
          hasMany: true,
          label: 'Written by people',
          admin: {
            description: 'Parts that came from the library catalog or were written by staff, not drafted with AI. The item page says which.',
          },
          options: [
            { label: 'Title and date', value: 'title' },
            { label: 'Description', value: 'description' },
            { label: 'Transcript', value: 'transcript' },
            { label: 'People, places and subjects', value: 'links' },
          ],
        },
        {
          name: 'status',
          type: 'select',
          label: 'Checking',
          defaultValue: 'ai_generated',
          admin: {
            readOnly: true,
            description: 'Follows the four checks above: Not checked, Partly checked, Fully checked.',
            components: { Cell: '/components/admin/ReviewStatusCell#ReviewStatusCell' },
          },
          options: [...CHECKING_OPTIONS],
        },
        {
          name: 'reviewedBy',
          type: 'relationship',
          relationTo: 'users',
          label: 'Last checked by',
          admin: { description: 'Fills in with your name when you tick a check. Choose someone else if they did the checking.' },
        },
        { name: 'reviewedAt', type: 'date', label: 'Last checked', admin: { readOnly: true } },
        {
          name: 'awaitingApproval',
          type: 'checkbox',
          label: 'Waiting for approval',
          access: { read: staffOnly },
          admin: {
            description:
              'Ticked automatically when a contributor (student worker) saves. Cleared when an editor approves: by publishing, or under Approve changes on the website.',
          },
        },
        {
          name: 'approvedBy',
          type: 'relationship',
          relationTo: 'users',
          label: 'Approved by',
          access: { read: staffOnly },
          admin: { readOnly: true, description: 'The editor who last approved this item: by publishing it, or under Approve changes. Staff only for now.' },
        },
        { name: 'approvedAt', type: 'date', label: 'Approved', access: { read: staffOnly }, admin: { readOnly: true } },
        { name: 'notes', type: 'textarea', access: { read: staffOnly }, admin: { description: 'Staff only.' } },
      ],
    },
    {
      name: 'ai',
      type: 'group',
      label: 'AI provenance',
      access: { read: staffOnly },
      admin: { position: 'sidebar', readOnly: true },
      fields: [
        { name: 'model', type: 'text' },
        { name: 'promptVersion', type: 'text' },
        { name: 'transcriptConfidence', type: 'number' },
        { name: 'lowConfidence', type: 'checkbox', admin: { description: 'Transcript confidence below 70.' } },
        { name: 'fieldConfidence', type: 'json' },
        // Kept when a person's version replaces the AI's, so staff can see what changed.
        { name: 'originalTitle', type: 'text', label: 'AI title (replaced)' },
        { name: 'originalDate', type: 'text', label: 'AI date (replaced)' },
        { name: 'originalDescription', type: 'textarea', label: 'AI description (replaced)' },
      ],
    },
    // Derived from checked parts only (hooks/items.ts derivePublic): what the public search matches
    // and the order and decades the public sees.
    { name: 'publicText', type: 'textarea', admin: { hidden: true } },
    { name: 'publicDateSort', type: 'date', index: true, admin: { hidden: true } },
    {
      name: 'importIssues',
      type: 'array',
      access: { read: staffOnly },
      admin: {
        position: 'sidebar',
        description: 'Problems the importer found and would not guess at. Resolve, then delete the row.',
      },
      fields: [{ name: 'issue', type: 'text' }],
    },
  ],
}
