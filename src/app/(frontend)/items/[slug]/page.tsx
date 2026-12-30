import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { FORMATS, PERSON_ROLES, RECORDING_FORMATS } from '@/collections/Items'
import { AnnotatedTranscript } from '@/components/AnnotatedTranscript'
import { FormattedText } from '@/components/FormattedText'
import { SuggestAnnotation } from '@/components/SuggestAnnotation'
import { TranscriptEditor } from '@/components/TranscriptEditor'
import { TranscriptView } from '@/components/TranscriptView'
import { ContextEvents } from '@/components/ContextEvents'
import { Paragraphs } from '@/components/Paragraphs'
import { RecordingPlayer } from '@/components/RecordingPlayer'
import { ItemGrid } from '@/components/ItemCard'
import { StaffStatus } from '@/components/StaffStatus'
import { eventsForItem, yearOf } from '@/lib/context'
import { displayDate } from '@/lib/dates'
import { convertsChinese, langAttr } from '@/lib/lang'
import { asMedia, src, srcSet } from '@/lib/media'
import { placeChecks } from '@/lib/checkMarks'
import { relatedItems, toLinkable, type Kind } from '@/lib/related'
import { checkingOf, visibilityOf } from '@/lib/itemStatus'
import { CHECKS, hiddenParts } from '@/lib/publicView'
import { recaptchaSiteKey } from '@/lib/recaptcha'
import { splitPages } from '@/lib/transcriptPages'
import { getViewer } from '@/lib/viewer'
import type { Annotation, Event, Genre, Item, Person, Place, Story, Subject, User } from '@/payload-types'

type Params = { params: Promise<{ slug: string }> }

async function load(slug: string) {
  const { payload, draft, access } = await getViewer()
  const res = await payload.find({
    collection: 'items',
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 2,
    draft,
    ...access,
  })
  return res.docs[0] as Item | undefined
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const item = await load((await params).slug)
  return item ? { title: item.title, description: item.description ?? undefined } : {}
}

const roleLabel = Object.fromEntries(PERSON_ROLES.map((r) => [r.value, r.label]))
const formatLabel: Record<string, string> = Object.fromEntries(FORMATS.map((f) => [f.value, f.label]))
const populated = <T extends { id: number }>(xs: (number | T)[] | null | undefined) =>
  (xs ?? []).filter((x): x is T => typeof x === 'object' && !!x)

/** Items sharing the most telling people, subjects and places, among those this visitor can see. */
async function loadRelated(item: Item) {
  const { payload, draft, access } = await getViewer()
  const all = await payload.find({
    collection: 'items',
    pagination: false,
    depth: 0,
    draft,
    // `review` lets the read hook tell which links the public may see; without it, it hides them all.
    select: { people: true, places: true, subjects: true, genres: true, review: true },
    ...access,
  })
  const ranked = relatedItems(toLinkable(item), all.docs.map((d) => toLinkable(d as Item)))
  if (!ranked.length) return []
  const docs = await payload.find({
    collection: 'items',
    where: { id: { in: ranked.map((r) => r.id) } },
    pagination: false,
    depth: 1,
    draft,
    ...access,
  })
  const byId = new Map((docs.docs as Item[]).map((d) => [d.id, d]))
  return ranked.filter((r) => byId.has(r.id)).map((r) => ({ ...r, item: byId.get(r.id)! }))
}

/** Events under way in the item's year, for the regions it concerns; editors' pins first. */
async function loadContext(item: Item) {
  const { payload, user, draft, access } = await getViewer()
  const events = (await payload.find({ collection: 'events', pagination: false, depth: 0, draft, sort: 'startYear', ...access })).docs as Event[]
  type Dated = Event & { startYear: number }
  const dated = (e: Event | undefined): e is Dated => typeof e?.startYear === 'number'
  const visible = new Map(events.map((e) => [e.id, e]))
  const pinned = (item.contextEvents ?? []).map((e) => visible.get(typeof e === 'object' ? e.id : e)).filter(dated)
  const year = yearOf(item.dateSort)
  const chosen = eventsForItem(
    { year, regions: item.regions ?? [], pinned, hideAutomatic: !!item.hideAutoContext },
    events.filter(dated),
  )
  return { events: chosen as Event[], year, staff: !!user }
}

/**
 * Approved annotations only, for everyone, so staff see the page as the public does. Staff also get a
 * count of those still awaiting review.
 */
async function loadAnnotations(item: Item) {
  const { payload, user } = await getViewer()
  const approved = (
    await payload.find({
      collection: 'annotations',
      where: { and: [{ item: { equals: item.id } }, { status: { equals: 'approved' } }] },
      pagination: false,
      depth: 0,
      overrideAccess: false,
      user,
    })
  ).docs as Annotation[]
  const pending = user
    ? (await payload.count({ collection: 'annotations', where: { and: [{ item: { equals: item.id } }, { status: { equals: 'submitted' } }] }, overrideAccess: false, user })).totalDocs
    : 0
  return { approved, pending }
}

/**
 * The places to check in the transcript, for signed-in staff while it is not yet checked: where a
 * second AI reading or the catalog record disagrees with it (collection transcript-checks).
 */
async function loadChecks(item: Item) {
  const { payload, user } = await getViewer()
  if (!user || !item.transcript || item.review?.transcriptChecked) return []
  const doc = (
    await payload.find({ collection: 'transcript-checks', where: { item: { equals: item.id } }, limit: 1, depth: 0, overrideAccess: false, user })
  ).docs[0]
  return placeChecks(item.transcript, doc?.marks)
}

/** Stories that draw on this item. */
async function loadStories(item: Item) {
  const { payload, draft, access } = await getViewer()
  return (await payload.find({ collection: 'stories', where: { documents: { in: [item.id] } }, depth: 1, pagination: false, draft, ...access })).docs as Story[]
}

export default async function ItemPage({ params }: Params) {
  const item = await load((await params).slug)
  if (!item) notFound()
  const related = await loadRelated(item)
  const context = await loadContext(item)
  const annotations = await loadAnnotations(item)
  const checks = await loadChecks(item)
  const stories = await loadStories(item)
  const { payload, user } = await getViewer()
  const settings = await payload.findGlobal({ slug: 'settings', depth: 0 })
  const rights = item.rights || settings.defaultRights
  // Originals for staff always; for the public only once the PI allows it.
  const fullResolution = !!user || !!settings.allowFullResolution

  const pages = (item.pages ?? []).map((p) => ({ media: asMedia(p.image), label: p.label })).filter((p) => p.media)
  // The listening copy, for a recording we hold and play ourselves.
  const audio = RECORDING_FORMATS.has(item.format ?? '') ? asMedia(item.recording) : null
  const people = (item.people ?? [])
    .map((row) => ({ person: typeof row.person === 'object' ? (row.person as Person) : null, role: row.role }))
    .filter((r): r is { person: Person; role: typeof r.role } => !!r.person)
  const places = populated<Place>(item.places)
  const subjects = populated<Subject>(item.subjects)
  const genres = populated<Genre>(item.genres)
  // Name each shared link, so a reader can see why an item is suggested.
  const names = new Map<string, string>()
  for (const { person } of people) names.set(`people:${person.id}`, person.name)
  for (const [kind, list] of [['places', places], ['subjects', subjects], ['genres', genres]] as const) {
    for (const t of list) names.set(`${kind}:${t.id}`, t.name)
  }
  const why = new Map(
    related.map((r) => [r.item.id, `Shared: ${r.shared.map((s) => names.get(`${s.kind as Kind}:${s.id}`)).filter(Boolean).join('; ')}`]),
  )
  const reviewer = typeof item.review?.reviewedBy === 'object' ? (item.review?.reviewedBy as User | null) : null
  const approver = typeof item.review?.approvedBy === 'object' ? (item.review?.approvedBy as User | null) : null
  // Staff read the whole record; this lists what the public cannot see yet.
  const hidden = user ? hiddenParts(item) : []
  // Staff read the latest edits; whether an earlier version of them is public decides "Not public" or
  // "Public, newer edits not public yet".
  const publicVersion =
    !!user &&
    item._status !== 'published' &&
    (await payload.findByID({ collection: 'items', id: item.id, draft: false, depth: 0, overrideAccess: true }))
      ._status === 'published'
  const approval = approver?.name
    ? `Last approved by ${approver.name}${item.review?.approvedAt ? `, ${new Date(item.review.approvedAt).toLocaleDateString('en-US', { dateStyle: 'long' })}` : ''}.`
    : 'No editor has approved it on the website yet.'
  const parts = [
    ['title', item.review?.titleChecked, 'title and date'],
    ['description', item.review?.descriptionChecked, 'description'],
    ['transcript', item.review?.transcriptChecked, 'transcript'],
    ['links', item.review?.linksChecked, 'people, places and subjects'],
  ] as const
  const checkedParts = parts.filter(([, checked]) => checked).map(([, , label]) => label)
  const archival = item.archival ?? {}
  // Held and shown by another institution: we keep the record and a link to the original, not the file.
  const elsewhere = !pages.length && !audio && archival.url ? archival.url : null
  const holder = archival.repository || 'the holding institution'
  const recording = RECORDING_FORMATS.has(item.format ?? '')
  // Checked parts split by who wrote them: people (the catalog, staff) or AI, then checked by staff. The
  // transcript of an item held elsewhere is the holder's, credited as such, so it is in neither.
  const byPeople = new Set(item.review?.byPeople ?? [])
  const attributed = parts.filter(([key]) => !(elsewhere && key === 'transcript'))
  const peopleParts = attributed.filter(([key, checked]) => checked && byPeople.has(key)).map(([, , label]) => label)
  const aiParts = attributed.filter(([key, checked]) => checked && !byPeople.has(key)).map(([, , label]) => label)
  // "The description was", but "the title and date were".
  const were = (list: string[]) => (list.length > 1 || list[0].includes(' and ') ? 'were' : 'was')
  // After "The": "title and date, the description and the people, places and subjects".
  const listed = (list: string[]) => {
    const xs = list.map((l, i) => (i ? `the ${l}` : l))
    return xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]
  }
  const translation = item.translation?.text?.trim() ? item.translation : null
  const verifier = typeof translation?.verifiedBy === 'object' ? (translation?.verifiedBy as User | null) : null
  const translationStatus = !translation
    ? null
    : translation.status === 'human'
      ? { short: 'translated by project staff', long: `Translated by ${translation.translator || 'project staff'}.`, checked: true }
      : translation.status === 'verified'
        ? {
            short: 'AI translation, checked by staff',
            long: `Translated with AI${translation.model ? ` (${translation.model})` : ''} and checked against the original${verifier?.name ? ` by ${verifier.name}` : ' by project staff'}${translation.verifiedAt ? ` on ${new Date(translation.verifiedAt).toLocaleDateString('en-US', { dateStyle: 'long' })}` : ''}.`,
            checked: true,
          }
        : {
            short: 'AI-generated, not yet checked',
            long: `Translated with AI${translation.model ? ` (${translation.model})` : ''} and not yet checked by project staff. It may contain errors; the original is authoritative.`,
            checked: false,
          }

  // One scan, as a figure: at the top of the page, and again beside its page of the transcript.
  const figure = ({ media, label }: (typeof pages)[number], i: number, sizes: string, eager: boolean) => {
    const image = (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src(media!, 'reading')}
        srcSet={fullResolution ? srcSet(media!) : srcSet(media!, ['thumbnail', 'card', 'reading'])}
        sizes={sizes}
        // From the title the visitor may see, not the stored alt text, which may predate a correction.
        alt={audio ? `${label || 'Photograph'}: ${item.title}` : `Page ${i + 1} of ${item.title}`}
        width={media!.width ?? undefined}
        height={media!.height ?? undefined}
        loading={eager ? 'eager' : 'lazy'}
      />
    )
    return (
      <figure key={media!.id} className="page">
        {fullResolution ? (
          <a href={media!.url ?? '#'} aria-label={audio ? `Open full-resolution photograph: ${label || 'the original'}` : `Open full-resolution scan of page ${i + 1}`}>
            {image}
          </a>
        ) : (
          <div className="page-frame">{image}</div>
        )}
        {/* A recording's images are photographs of the tape, not pages: caption them by what they show. */}
        <figcaption>
          {audio ? (
            label || 'Photograph'
          ) : (
            <>
              Page {i + 1}
              {/* Labels such as "Recto" add information; "page 2" only repeats the number. */}
              {label && !/^page\s*\d+$/i.test(label.trim()) ? ` · ${label}` : ''}
            </>
          )}
        </figcaption>
      </figure>
    )
  }
  // Each scan beside its own page of text, when the visitor can read the transcript and its [page N]
  // markers match the scans one for one. The top of the page then shows the first scan only.
  const paged =
    !audio && !elsewhere && !translation && pages.length > 1 && !!item.transcript && splitPages(item.transcript)?.length === pages.length

  return (
    <article className="item">
      {user && (
        <StaffStatus
          visibility={visibilityOf({ status: item._status, publicVersion, hold: item.hold })}
          checking={checkingOf(item.review)}
          hold={item.hold}
          holdNote={item.holdNote}
          awaiting={item.review?.awaitingApproval}
          approval={approval}
          notYetPublic={hidden.filter((h) => !CHECKS.some((c) => c.label === h))}
          editHref={`/admin/collections/items/${item.id}`}
        />
      )}

      {/* The collection on this site it belongs to; the public sees it only once that is published. */}
      {typeof item.set === 'object' && item.set && (
        <p className={`set-crumb set-${item.set.color ?? 'slate'}`}>
          <Link href={`/collection/${item.set.slug}`}>
            <span className="visually-hidden">Collection: </span>
            {item.set.title}
          </Link>
        </p>
      )}

      <header className="item-header">
        <p className="eyebrow">
          {item.format && item.format !== 'document' ? `${formatLabel[item.format]} · ` : ''}
          {item.itemId}
        </p>
        {/* Catalog titles can run to a sentence or two; set them smaller so the scans stay in view. */}
        <h1 className={item.title.length > 90 ? 'title-long' : undefined}>{item.title}</h1>
        {/* "Undated" only when someone has checked that it is; an unchecked date is simply not shown. */}
        {(item.date || item.review?.titleChecked) && <p className="item-date">{displayDate(item.date)}</p>}
        {!user && checkedParts.length < 4 && (
          <p className="notice notice-unreviewed">
            {elsewhere ? (
              <>
                Project staff are still checking parts of this record. They will appear here once checked. The original
                at {holder} is the authoritative record.
              </>
            ) : (
              <>
                Project staff are still checking parts of this record that were drafted with AI
                {checkedParts.length ? '' : ' — its description, transcript and the people and places it names'}. They
                will appear here once checked. The {audio ? 'recording is' : 'scans are'} the authoritative record.
              </>
            )}
          </p>
        )}
      </header>

      <div className="item-layout">
        <section
          className={elsewhere ? 'item-elsewhere' : audio ? 'item-recording' : 'item-pages'}
          aria-label={elsewhere || audio ? undefined : 'Scans'}
          aria-labelledby={elsewhere ? 'elsewhere-heading' : audio ? 'recording-heading' : undefined}
        >
          {/* A recording we hold: its listening copy plays here; the transcript's times play from that point. */}
          {audio && (
            <>
              {archival.extent && <p className="eyebrow">{archival.extent}</p>}
              <h2 id="recording-heading">The recording</h2>
              <RecordingPlayer src={audio.url ?? ''} type={audio.mimeType} label={`Recording: ${item.title}`} />
              {item.transcript && <p>Select a time in the transcript below to play from that point.</p>}
            </>
          )}
          {/* No scans: the original is held and shown by another institution, so link to it. */}
          {elsewhere && (
            <>
              {/* The format is already above the title; the length is new here. */}
              {archival.extent && <p className="eyebrow">{archival.extent}</p>}
              <h2 id="elsewhere-heading">{recording ? 'The recording' : 'The original'}</h2>
              <p>
                {recording ? 'This recording is' : 'The original is'} held by {holder}, and{' '}
                {recording ? 'plays' : 'can be seen'} on its website.
              </p>
              <a className="button" href={elsewhere}>
                {item.format === 'video' ? 'Watch' : recording ? 'Listen' : 'View'} at {holder}
                <span className="visually-hidden"> (another website)</span>
                <span aria-hidden="true">↗</span>
              </a>
            </>
          )}
          {(paged ? pages.slice(0, 1) : pages).map((p, i) => figure(p, i, '(min-width: 960px) 55vw, 100vw', i === 0))}
          {paged && (
            <p className="paged-jump">
              <a href="#transcript">
                All {pages.length} pages, each beside its transcript<span aria-hidden="true"> ↓</span>
              </a>
            </p>
          )}
        </section>

        <div className="item-text">
          {item.description && (
            <section aria-labelledby="desc-heading">
              <h2 id="desc-heading">Description</h2>
              <Paragraphs text={item.description} />
            </section>
          )}

          {stories.length > 0 && (
            <section aria-labelledby="stories-heading" className="item-stories">
              <h2 id="stories-heading">In the stories</h2>
              <ul role="list">
                {stories.map((s) => {
                  const portrait = asMedia(s.subject?.portrait)
                  return (
                    <li key={s.id}>
                      <Link href={`/stories/${s.slug}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {portrait && <img src={src(portrait, 'thumbnail')} alt="" width={48} height={48} />}
                        <span>
                          <strong>{s.title}</strong>
                          {s.subject?.lifeDates && <span className="card-meta">{s.subject.lifeDates}</span>}
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {people.length > 0 && (
            <section aria-labelledby="people-heading">
              <h2 id="people-heading">People</h2>
              <ul className="links" role="list">
                {people.map(({ person, role }) => (
                  <li key={`${person.id}-${role}`}>
                    <Link href={`/people/${person.slug}`}>{person.name}</Link>{' '}
                    <span className="role">{roleLabel[role]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <dl className="facts">
            {places.length > 0 && <Terms label="Place" base="/places" terms={places} />}
            {subjects.length > 0 && <Terms label="Subjects" base="/subjects" terms={subjects} />}
            {genres.length > 0 && <Terms label="Genre" base="/genres" terms={genres} />}
            {item.language && (
              <>
                <dt>Language</dt>
                <dd>{item.language}</dd>
              </>
            )}
            {translationStatus && (
              <>
                <dt>Translation</dt>
                <dd>
                  <a href="#translation">English</a> <span className="muted">({translationStatus.short})</span>
                </dd>
              </>
            )}
            {(
              [
                ['Creator', archival.creator],
                ['Type', archival.type],
                ['Extent', [archival.extent, archival.dimensions].filter(Boolean).join(' · ')],
                ['Theme', archival.theme],
                ['Digital collection', archival.digitalCollection],
                ['Repository', archival.repository],
                ['Archival collection', archival.collection],
                ['Box and folder', [archival.box, archival.folder].filter(Boolean).join(', ')],
                ['Shelf', archival.shelf],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([label, v]) => (
                <Fact key={label} label={label} value={v as string} />
              ))}
            {archival.url && !elsewhere && (
              <>
                <dt>Online</dt>
                <dd>
                  <a href={archival.url}>{archival.repository || new URL(archival.url).hostname}</a>
                </dd>
              </>
            )}
            {rights && (
              <>
                <dt>Rights</dt>
                <dd>{rights}</dd>
              </>
            )}
          </dl>

          <aside className="provenance" aria-label="How this record was made">
            <p>
              {elsewhere
                ? `The catalog record${item.transcript ? ' and transcript come' : ' comes'} from ${holder}.${
                    item.transcript && item.review?.transcriptChecked
                      ? ` Project staff have checked the transcript against the ${recording ? 'recording' : 'original'}.`
                      : ''
                  }`
                : audio
                  ? 'The recording was digitized from the original tape.'
                  : archival.repository && !/Havighurst|Miami University/i.test(archival.repository)
                    ? `The scans come from ${archival.repository}.`
                    : 'The scans and catalog record come from the library.'}{' '}
              {peopleParts.length > 0 && (
                <>
                  The {listed(peopleParts)} {were(peopleParts)} written by library and project
                  staff.{' '}
                </>
              )}
              {aiParts.length > 0 ? (
                <>
                  The {listed(aiParts)} {were(aiParts)} drafted with AI and checked by
                  project staff{reviewer?.name ? ` (last by ${reviewer.name}` : ''}
                  {reviewer?.name && item.review?.reviewedAt
                    ? `, ${new Date(item.review.reviewedAt).toLocaleDateString('en-US', { dateStyle: 'long' })})`
                    : reviewer?.name
                      ? ')'
                      : ''}
                  .
                </>
              ) : (
                checkedParts.length === 0 && (
                  <>Other parts of the record are drafted with AI and shown once project staff have checked them.</>
                )
              )}
            </p>
          </aside>

          <ContextEvents events={context.events} regions={item.regions ?? []} year={context.year} staff={context.staff} />
        </div>
      </div>

      {item.transcript && (
        <section
          id="transcript"
          className={`transcript${translation ? ' has-translation' : ''}${paged ? ' is-paged' : ''}`}
          aria-labelledby="transcript-heading"
        >
          <h2 id="transcript-heading">{translation ? 'Transcript and translation' : 'Transcript'}</h2>
          {/* Signed-in staff correct the transcript here; saves are logged and versioned. */}
          {user && !elsewhere && (
            <TranscriptEditor
              itemId={item.id}
              transcript={item.transcript}
              status={item._status === 'published' ? 'published' : 'draft'}
              role={((user as User).role ?? 'contributor') as 'admin' | 'editor' | 'contributor'}
              updatedAt={item.updatedAt}
              checked={!!item.review?.transcriptChecked}
            />
          )}
          {audio ? (
            <p className="transcript-note">
              Transcribed from the recording, with times counted from its start. It keeps the speakers&rsquo; own
              words, including language that may be harmful &mdash; see our{' '}
              <Link href="/harmful-language">statement on potentially harmful language</Link>. The recording is the
              authoritative record.
            </p>
          ) : elsewhere ? (
            <p className="transcript-note">
              Transcript from {holder}
              {recording ? ', with times counted from the start of the recording' : ''}. It keeps the speakers&rsquo;
              own words, including language that may be harmful &mdash; see our{' '}
              <Link href="/harmful-language">statement on potentially harmful language</Link>.
            </p>
          ) : (
            <p className="transcript-note">
              Transcribed following the DAAHO Transcription Policy: original spelling is kept with corrections in
              [brackets]; [illegible] marks words that could not be read. The document&rsquo;s original wording is kept,
              including language that may be harmful &mdash; see our{' '}
              <Link href="/harmful-language">statement on potentially harmful language</Link>.
            </p>
          )}
          {annotations.pending > 0 && (
            <p className="notice notice-staff" role="status">
              {annotations.pending} {annotations.pending === 1 ? 'annotation is' : 'annotations are'} awaiting review and
              not shown here. <Link href="/review/annotations">Review annotations</Link>
            </p>
          )}
          {translationStatus && (
            <p className={`translation-status${translationStatus.checked ? ' is-checked' : ''}`}>
              <strong>About the English translation:</strong> {translationStatus.long}
            </p>
          )}
          {checks.length > 0 && (
            <p className="notice notice-staff check-legend">
              <strong>
                {checks.length} {checks.length === 1 ? 'place' : 'places'} to check
              </strong>{' '}
              {checks.length === 1 ? 'is' : 'are'} marked <mark className="check-mark check-mark-sample">like this</mark>, where a
              second AI reading or the catalog record disagrees with the transcript. Read the whole transcript against the scan
              once, as always, and look closely at each mark: point at it, or move to it with Tab, to see the other reading. The
              scan decides; either reading may be wrong. Only signed-in staff see the marks, and they go once the transcript is
              checked.
            </p>
          )}
          {paged && <TranscriptView targetId="transcript-text" pageCount={pages.length} />}
          <div className="transcript-columns">
            <div className="transcript-col">
              {translation && <h3 className="col-label">Original{item.language ? ` · ${item.language}` : ''}</h3>}
              <AnnotatedTranscript
                text={item.transcript}
                annotations={annotations.approved}
                lang={langAttr(item.language)}
                chinese={convertsChinese(item.language)}
                seekable={!!audio}
                id="transcript-text"
                pageFigures={paged ? pages.map((p, i) => figure(p, i, '(min-width: 960px) 45vw, 100vw', false)) : undefined}
                checks={checks}
              />
              {/* Visitors may suggest notes on a published transcript; editors approve them first. */}
              {item._status === 'published' && (recaptchaSiteKey() || process.env.NODE_ENV !== 'production') && (
                <SuggestAnnotation itemId={item.id} targetId="transcript-text" siteKey={recaptchaSiteKey()} signedIn={!!user} />
              )}
            </div>
            {translation && translationStatus && (
              <div className="transcript-col" id="translation">
                <h3 className="col-label">English translation</h3>
                <div className="transcript-body translation-body" lang="en">
                  <FormattedText text={translation.text ?? ''} />
                </div>
                {translation.note && (
                  <p className="translation-note">
                    <strong>Note on the translation:</strong> {translation.note}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {related.length > 0 && (
        <section className="related" aria-labelledby="related-heading">
          <h2 id="related-heading">Related items</h2>
          <ItemGrid items={related.map((r) => r.item)} notes={why} />
        </section>
      )}
    </article>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  )
}

function Terms({ label, base, terms }: { label: string; base: string; terms: { id: number; name: string; slug?: string | null }[] }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <ul className="inline-list" role="list">
          {terms.map((t) => (
            <li key={t.id}>
              <Link href={`${base}/${t.slug}`}>{t.name}</Link>
            </li>
          ))}
        </ul>
      </dd>
    </>
  )
}
