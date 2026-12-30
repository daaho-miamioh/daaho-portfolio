import Link from 'next/link'

import { displayDate } from '@/lib/dates'
import { citationParts } from '@/lib/sourceCitation'
import type { Event } from '@/payload-types'

/** "China", "China and Japan", "China, Japan and Korea" */
function listOf(xs: string[]): string {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
}

export function eventDate(e: Pick<Event, 'startDate' | 'endDate'>): string {
  return displayDate(e.endDate ? `${e.startDate}–${e.endDate}` : e.startDate)
}

type Source = NonNullable<Event['sources']>[number]

/** A citation with its title linked and book and journal titles in italics. */
function SourceCitation({ source }: { source: Source }) {
  const parts = citationParts(source.citation)
  const shown = parts.map((p, i) => (p.italic ? <cite key={i}>{p.text}</cite> : <span key={i}>{p.text}</span>))
  // The linked parts always sit together, between the citation's one pair of brackets.
  const first = parts.findIndex((p) => p.linked)
  const end = first + parts.filter((p) => p.linked).length
  const words = shown.slice(first, end)
  return (
    <>
      {shown.slice(0, first)}
      {source.url ? <a href={source.url} rel="noopener noreferrer">{words}</a> : words}
      {shown.slice(end)}
    </>
  )
}

/** One event, in the order of the project's timeline document: title, other names (each tagged with its language for screen readers), date, text, sources. */
export function EventEntry({ event, staff, showSources = false }: { event: Event; staff: boolean; showSources?: boolean }) {
  return (
    <li className="event" id={`event-${event.slug}`}>
      <h3 className="event-title">{event.title}</h3>
      {(event.names ?? []).length > 0 && (
        <p className="event-names">
          {(event.names ?? []).map((n, i) => (
            <span key={n.id ?? n.name}>
              {i > 0 && <span className="event-names-sep"> | </span>}
              <span lang={n.language}>{n.name}</span>
            </span>
          ))}
        </p>
      )}
      <p className="event-date">{eventDate(event)}</p>
      <p className="event-summary">{event.summary}</p>
      {showSources && (event.sources ?? []).length > 0 && (
        <div className="event-sources">
          <h4>Sources</h4>
          <ul>
            {(event.sources ?? []).map((source, i) => (
              <li key={source.id ?? i}>
                <SourceCitation source={source} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {staff && event.review?.status !== 'reviewed' && <p className="badge badge-draft">Not public · Not checked</p>}
      {staff && event._status !== 'published' && event.review?.status === 'reviewed' && <p className="badge badge-draft">Not public · Fully checked</p>}
    </li>
  )
}

export function ContextEvents({ events, regions, year, staff }: { events: Event[]; regions: string[]; year: number | null; staff: boolean }) {
  if (!events.length) return null
  return (
    <aside className="context" aria-labelledby="context-heading">
      <h2 id="context-heading">Historical context</h2>
      <p className="context-note">
        Events of the time{regions.length ? ` in the history of ${listOf(regions)}` : ''}, added by project staff. This document does not
        necessarily refer to them.
      </p>
      <ul role="list">
        {events.map((e) => (
          <EventEntry key={e.id} event={e} staff={staff} />
        ))}
      </ul>
      {year && <Link href={`/timeline#decade-${Math.floor(year / 10) * 10}`}>See the timeline</Link>}
    </aside>
  )
}
