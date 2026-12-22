import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { AccessRequests } from './collections/AccessRequests'
import { Annotations } from './collections/Annotations'
import { Events } from './collections/Events'
import { Genres } from './collections/Genres'
import { Items } from './collections/Items'
import { Media } from './collections/Media'
import { MergeRequests } from './collections/MergeRequests'
import { TranscriptChecks } from './collections/TranscriptChecks'
import { People } from './collections/People'
import { Places } from './collections/Places'
import { ProjectEvents } from './collections/ProjectEvents'
import { Sets } from './collections/Sets'
import { Stories } from './collections/Stories'
import { Subjects } from './collections/Subjects'
import { Team } from './collections/Team'
import { Users } from './collections/Users'
import { About } from './globals/About'
import { Home } from './globals/Home'
import { Settings } from './globals/Settings'
import { activityLog } from './hooks/activity'
import { emailAdapter } from './lib/email'
import { PAYLOAD_VERSION_LABELS } from './lib/itemStatus'

/**
 * Where uploaded files live. Locally: the ./media folder. In production: a PRIVATE S3-compatible bucket
 * (Cloudflare R2 or AWS S3), set by the S3_* variables.
 *
 * Not Vercel Blob: Payload's Vercel Blob adapter only writes public blobs, and these are archival scans
 * whose rights are not yet cleared — a public bucket with guessable names (AAMU-0001_Recto.jpg) would
 * undo the rule that a scan is private until its item is published.
 *
 * Every file request still goes through Payload, which checks the media collection's read access first
 * and only then redirects to a short-lived signed URL. That keeps unpublished scans private, and keeps
 * 4-9 MB originals out of Vercel's 4.5 MB function response limit.
 */
// Registered in every environment, enabled only when a bucket is configured. A plugin that existed only
// in production would add a column (_objectKey) and an admin component that local migrations and the
// import map never saw, and production would fail on its first upload.
const storage = s3Storage({
  enabled: Boolean(process.env.S3_BUCKET),
  alwaysInsertFields: true,
  collections: { media: { signedDownloads: { expiresIn: 300 } } },
  bucket: process.env.S3_BUCKET || '',
  config: {
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || 'auto',
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    },
  },
})

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      titleSuffix: ' — DAAHO',
      icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/brand/daaho-mark.svg' }],
    },
    components: {
      graphics: {
        Logo: '/components/admin/Brand#Logo',
        Icon: '/components/admin/Brand#Icon',
      },
      // Under the sign-in form: the way in for someone without an account.
      afterLogin: ['/components/admin/RequestAccessLink#RequestAccessLink'],
      // In the menu: back to the website, where signed-in staff also see drafts.
      afterNavLinks: ['/components/admin/WebsiteLink#WebsiteLink'],
    },
  },
  collections: [Items, Sets, Stories, Annotations, Events, People, MergeRequests, TranscriptChecks, Places, Subjects, Genres, Media, ProjectEvents, Team, Users, AccessRequests],
  globals: [Home, About, Settings],
  // Payload's words for drafts and publishing, in the site's own: Not public, Public, Make public (src/lib/itemStatus.ts).
  i18n: { translations: { en: { version: PAYLOAD_VERSION_LABELS } } },
  editor: lexicalEditor(),
  // Invitations and password resets. Resend on Vercel, the library's mail server later: see src/lib/email.ts.
  email: emailAdapter(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    // Production schema changes go through migrations (src/migrations), run by `vercel-build`;
    // development keeps pushing the schema automatically.
    migrationDir: path.resolve(dirname, 'migrations'),
  }),
  sharp,
  // The activity log comes last, so it also sees what other plugins add.
  plugins: [storage, activityLog],
})
