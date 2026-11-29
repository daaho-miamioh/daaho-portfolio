import { notFound } from 'next/navigation'

/**
 * Any address no other page claims. The site has two root layouts (the website and the admin), so
 * Next has no single layout to wrap an unknown address in and would show its bare default 404, with
 * no menu or way back. Catching the address here shows the website's own "Page not found" (in
 * not-found.tsx) inside its header and footer, still with a 404 status. More specific routes,
 * the admin's and the API's included, always win over this one.
 */
export default function Missing(): never {
  notFound()
}
