import Link from 'next/link'

/** For an address with no page, and for an item or page that is not published. */
export default function NotFound() {
  return (
    <>
      {/* The layout's default title would name only the site; this page has no metadata of its own. */}
      <title>Page not found — DAAHO</title>
      <h1>Page not found</h1>
      <p className="lede">
        There is no page at this address, or what was here has not been published yet. If you followed a link from
        another site, the address may have changed.
      </p>
      <form className="collection-search" method="get" action="/items" role="search" aria-label="Search the collection">
        <label htmlFor="not-found-q">Search the collection</label>
        <div>
          <input id="not-found-q" name="q" type="search" />
          <button type="submit" className="button">
            Search
          </button>
        </div>
      </form>
      <p className="not-found-more">
        Or go to the <Link href="/">home page</Link>, <Link href="/collection">the collections</Link>,{' '}
        <Link href="/items">all items</Link> or <Link href="/stories">the stories</Link>.
      </p>
    </>
  )
}
