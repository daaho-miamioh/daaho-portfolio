import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { CHECKS } from '@/lib/publicView'
import { getViewer } from '@/lib/viewer'
import type { Item, User } from '@/payload-types'

import { approveChange } from './actions'

export const metadata: Metadata = { title: 'Approve changes', robots: { index: false } }

const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '')

/**
 * The editors' queue: items a student worker (contributor) has changed since an editor last approved
 * them. Each change waits here until an editor approves it.
 */
export default async function ApproveChangesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { payload, user } = await getViewer()
  const role = (user as User | null)?.role
  if (role !== 'admin' && role !== 'editor') notFound()
  const { status } = await searchParams

  const waiting = (
    await payload.find({
      collection: 'items',
      where: { 'review.awaitingApproval': { equals: true } },
      pagination: false,
      depth: 1,
      draft: true,
      sort: '-updatedAt',
      overrideAccess: false,
      user,
    })
  ).docs as Item[]
  const published = new Set(
    waiting.length
      ? (
          await payload.find({
            collection: 'items',
            where: { and: [{ id: { in: waiting.map((i) => i.id) } }, { _status: { equals: 'published' } }] },
            pagination: false,
            depth: 0,
            draft: false,
            select: { _status: true },
            overrideAccess: false,
            user,
          })
        ).docs.map((d) => d.id)
      : [],
  )

  return (
    <>
      <h1>Approve changes</h1>
      <p className="lede">
        Student workers check the AI drafts and save their changes; nothing they save is public until an editor approves
        it here. Open the item to read it, or compare versions in the admin, before you approve.
      </p>
      <p>
        An item already on the public site: <strong>Approve and publish</strong> makes the student&rsquo;s version public.
        An item never published: <strong>Approve</strong> records your approval and keeps it unpublished. Publish a new
        item from the admin when its rights and review are settled.
      </p>
      {status && (
        <p className={`notice ${status.startsWith('Not done') ? 'notice-draft' : 'notice-staff'}`} role="status">
          {status}
        </p>
      )}
      <p>
        <strong>{waiting.length}</strong> {waiting.length === 1 ? 'item is' : 'items are'} waiting.
      </p>
      <ul role="list" className="merge-request-list">
        {waiting.map((item) => {
          const checked = CHECKS.filter((c) => item.review?.[c.name]).map((c) => c.label)
          const checker = typeof item.review?.reviewedBy === 'object' ? (item.review.reviewedBy as User | null) : null
          const isPublic = published.has(item.id)
          return (
            <li key={item.id} className="merge-request queue-item">
              <p>
                <strong>
                  <Link href={`/items/${item.slug ?? item.id}`}>
                    {item.itemId} · {item.title}
                  </Link>
                </strong>{' '}
                <span className={`badge ${isPublic ? 'badge-ok' : 'badge-draft'}`}>{isPublic ? 'public' : 'never published'}</span>
              </p>
              <p className="card-meta">
                Checked: {checked.length ? checked.join(', ') : 'nothing ticked yet'}
                {checker?.name ? ` · last checked by ${checker.name}${item.review?.reviewedAt ? `, ${when(item.review.reviewedAt)}` : ''}` : ''}
                {` · last saved ${when(item.updatedAt)}`}
              </p>
              <form action={approveChange} className="cluster-actions">
                <input type="hidden" name="id" value={item.id} />
                {isPublic ? (
                  <button type="submit" name="intent" value="publish" className="button">
                    Approve and publish
                  </button>
                ) : (
                  <button type="submit" name="intent" value="approve" className="button">
                    Approve (stays unpublished)
                  </button>
                )}
                <a className="button-secondary" href={`/admin/collections/items/${item.id}/versions`}>
                  Compare versions in the admin
                </a>
              </form>
            </li>
          )
        })}
      </ul>
    </>
  )
}
