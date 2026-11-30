import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { getViewer } from '@/lib/viewer'
import type { Item, MergeRequest, Person, User } from '@/payload-types'

import { decideProposal, reviewCluster } from './actions'

export const metadata: Metadata = { title: 'Review possible duplicates', robots: { index: false } }

const idOf = (v: number | { id: number } | null | undefined) => (typeof v === 'object' && v ? v.id : v ?? undefined)
const when = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-US', { dateStyle: 'medium' }) : '')

/** Group people linked by "possible duplicate" into clusters; each cluster is one decision. */
function clusters(people: Person[]): Person[][] {
  const byId = new Map(people.map((p) => [p.id, p]))
  const seen = new Set<number>()
  const out: Person[][] = []
  for (const p of people) {
    if (seen.has(p.id) || !(p.possibleDuplicates ?? []).length) continue
    const group: Person[] = []
    const stack = [p.id]
    while (stack.length) {
      const id = stack.pop()!
      if (seen.has(id) || !byId.has(id)) continue
      seen.add(id)
      const person = byId.get(id)!
      group.push(person)
      for (const d of person.possibleDuplicates ?? []) stack.push(idOf(d)!)
    }
    if (group.length > 1) out.push(group.sort((a, b) => a.name.localeCompare(b.name)))
  }
  return out.sort((a, b) => b.length - a.length || a[0].name.localeCompare(b[0].name))
}

export default async function ReviewPeoplePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { payload, user } = await getViewer()
  const role = (user as User | null)?.role
  if (!user || !role) notFound()
  const canDecide = role === 'admin' || role === 'editor'
  const { status } = await searchParams

  const people = (
    await payload.find({ collection: 'people', pagination: false, depth: 0, draft: true, overrideAccess: false, user })
  ).docs as Person[]
  const items = (
    await payload.find({ collection: 'items', pagination: false, depth: 0, draft: true, select: { people: true }, overrideAccess: false, user })
  ).docs as Pick<Item, 'id' | 'people'>[]
  const itemCount = new Map<number, number>()
  for (const it of items) for (const id of new Set((it.people ?? []).map((r) => idOf(r.person)!))) itemCount.set(id, (itemCount.get(id) ?? 0) + 1)

  const requests = (
    await payload.find({ collection: 'merge-requests', pagination: false, depth: 1, sort: '-createdAt', limit: 200, overrideAccess: false, user })
  ).docs as MergeRequest[]
  const pending = requests.filter((r) => r.status === 'pending')
  const recent = requests.filter((r) => r.status !== 'pending').slice(0, 20)
  const proposedFor = new Set<number>()
  for (const r of pending) {
    const stored = (r.proposal ?? {}) as { keep?: number | null; people?: number[] }
    for (const id of [stored.keep, ...(stored.people ?? [])]) if (typeof id === 'number') proposedFor.add(id)
  }
  const nameOf = (u: MergeRequest['proposedBy']) => (typeof u === 'object' && u ? u.name : '')

  const groups = clusters(people)

  return (
    <>
      <h1>Possible duplicates</h1>
      <p className="lede">
        The importer proposes these when names share a surname and their initials agree. It never merges them itself.
        For each group, check the documents, choose the record to keep (its name becomes the official name), tick the
        ones that are the same person, and merge — or mark them as different people. Every other spelling is kept and
        still finds the person in search.
      </p>
      {canDecide ? (
        <p>
          A merge you make here takes effect at once. Proposals from student workers wait below for an editor other than
          the proposer. Any merge can be undone under Recent decisions.
        </p>
      ) : (
        <p>
          Your choice is sent to an editor as a proposal; nothing changes until an editor approves it. Say which documents
          show it, in a sentence. Wives, children and relatives with the same surname (for example &ldquo;Upham,
          Mrs.&rdquo; or &ldquo;Upham, Mary&rdquo; beside &ldquo;Upham, A. H.&rdquo;) are different people: do not tick them.
        </p>
      )}
      {status && (
        <p className={`notice ${status.startsWith('Not done') ? 'notice-draft' : 'notice-staff'}`} role="status">
          {status}
        </p>
      )}

      {pending.length > 0 && (
        <section aria-labelledby="pending-heading" className="merge-requests">
          <h2 id="pending-heading">Waiting for approval ({pending.length})</h2>
          <ul role="list" className="merge-request-list">
            {pending.map((r) => (
              <li key={r.id} className="merge-request">
                <p>
                  <strong>{r.summary}</strong>
                </p>
                <p className="card-meta">
                  Proposed by {nameOf(r.proposedBy) || 'a contributor'} on {when(r.createdAt)}
                </p>
                {r.evidence && <p className="merge-evidence">Why: {r.evidence}</p>}
                {canDecide && (
                  <form action={decideProposal} className="merge-decision">
                    <input type="hidden" name="id" value={r.id} />
                    <label htmlFor={`note-${r.id}`}>Note to the proposer (optional)</label>
                    <input id={`note-${r.id}`} name="note" type="text" maxLength={500} />
                    <div className="cluster-actions">
                      <button type="submit" name="intent" value="approve" className="button">
                        Approve
                      </button>
                      <button type="submit" name="intent" value="decline" className="button-secondary">
                        Decline
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2>Groups to review</h2>
      <p>
        <strong>{groups.length}</strong> {groups.length === 1 ? 'group' : 'groups'} to review.
      </p>

      {groups.map((group) => {
        const waiting = group.some((p) => proposedFor.has(p.id))
        return (
          <form key={group[0].id} action={reviewCluster} className="cluster">
            <fieldset>
              <legend>{group[0].name.split(',')[0]}</legend>
              {waiting && <p className="badge badge-draft">A proposal for this group is waiting for approval</p>}
              <table>
                <thead>
                  <tr>
                    <th scope="col">Keep</th>
                    <th scope="col">Same person</th>
                    <th scope="col">Name</th>
                    <th scope="col">Also written as</th>
                    <th scope="col">Items</th>
                  </tr>
                </thead>
                <tbody>
                  {group.map((p, i) => {
                    const others = (p.aliases ?? []).map((a) => a.value).filter((a) => a !== p.name)
                    return (
                      <tr key={p.id}>
                        <td>
                          <input type="radio" name="keep" value={p.id} defaultChecked={i === 0} aria-label={`Keep ${p.name}`} />
                        </td>
                        <td>
                          <input type="checkbox" name="selected" value={p.id} aria-label={`${p.name} is the same person`} />
                        </td>
                        <td>
                          <Link href={`/people/${p.slug}`}>{p.name}</Link>
                          {p.kind !== 'person' && <span className="role"> ({p.kind})</span>}
                          {p.needsReview && <span className="badge badge-draft">uncertain reading</span>}
                        </td>
                        <td className="card-meta">{others.join('; ') || '—'}</td>
                        <td>{itemCount.get(p.id) ?? 0}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <label htmlFor={`evidence-${group[0].id}`}>
                Why{canDecide ? ' (optional)' : ''}: which documents or facts show it
              </label>
              <textarea
                id={`evidence-${group[0].id}`}
                name="evidence"
                rows={2}
                maxLength={2000}
                aria-required={canDecide ? undefined : true}
              />
              <div className="cluster-actions">
                <button type="submit" name="intent" value="merge" className="button">
                  {canDecide ? 'Merge ticked into kept' : 'Propose: ticked are the same person'}
                </button>
                <button type="submit" name="intent" value="different" className="button-secondary">
                  {canDecide ? 'Ticked are different people' : 'Propose: ticked are different people'}
                </button>
              </div>
            </fieldset>
          </form>
        )
      })}

      {recent.length > 0 && (
        <section aria-labelledby="recent-heading" className="merge-requests">
          <h2 id="recent-heading">Recent decisions</h2>
          <ul role="list" className="merge-request-list">
            {recent.map((r) => (
              <li key={r.id} className="merge-request">
                <p>
                  <strong>{r.summary}</strong>{' '}
                  <span className={`badge ${r.status === 'approved' ? 'badge-ok' : 'badge-draft'}`}>{r.status}</span>
                </p>
                <p className="card-meta">
                  {nameOf(r.proposedBy) && <>Proposed by {nameOf(r.proposedBy)}. </>}
                  {r.decidedBy && (
                    <>
                      {r.status === 'declined' ? 'Declined' : 'Approved'} by {nameOf(r.decidedBy)} on {when(r.decidedAt)}.{' '}
                    </>
                  )}
                  {r.undoneBy && (
                    <>
                      Undone by {nameOf(r.undoneBy)} on {when(r.undoneAt)}.
                    </>
                  )}
                </p>
                {r.decisionNote && <p className="merge-evidence">Note: {r.decisionNote}</p>}
                {canDecide && r.status === 'approved' && (
                  <form action={decideProposal}>
                    <input type="hidden" name="id" value={r.id} />
                    <button type="submit" name="intent" value="undo" className="button-secondary">
                      Undo
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
