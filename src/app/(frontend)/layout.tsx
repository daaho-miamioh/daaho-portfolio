import { Analytics } from '@vercel/analytics/next'
import { Geist, Geist_Mono } from 'next/font/google'
import Link from 'next/link'
import React from 'react'

import { ChineseScriptToggle } from '@/components/ChineseScriptToggle'
import { SignOutButton } from '@/components/SignOutButton'
import { MainNav, SectionNav } from '@/components/SiteNav'
import { SECTIONS } from '@/lib/sections'
import { getViewer } from '@/lib/viewer'
import type { User } from '@/payload-types'

import './styles.css'

// Downloaded at build time and served from this site, so visitors' browsers never contact Google.
const sans = Geist({ subsets: ['latin'], variable: '--font-sans', display: 'swap' })
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap' })

export const metadata = {
  title: { default: 'Documenting Asian American Histories in Ohio', template: '%s — DAAHO' },
  description:
    'Letters, records and recordings on Asian American lives in Ohio, from the archives of Miami University and from partner collections.',
}

// The footer repeats the menus from the same list (src/lib/sections.ts), so the two always match.
const tabsOf = (href: string) => SECTIONS.find((s) => s.href === href)?.tabs ?? []
const EXPLORE = [...tabsOf('/collection'), ...SECTIONS.filter((s) => !s.tabs).map((s) => [s.href, s.label] as const)]
const PROJECT = tabsOf('/about')

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { payload, user } = await getViewer()
  const home = await payload.findGlobal({ slug: 'home', depth: 0, overrideAccess: false, user })
  const submit = home.submitLink?.url ? { url: home.submitLink.url, label: home.submitLink.label || 'Submit a collection' } : null
  const role = (user as User | null)?.role
  const canReview = role === 'admin' || role === 'editor'
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <div className="wrap header-inner">
            <Link href="/" className="site-title">
              {/* The name is in the text beside it, so the logo itself is not announced. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/daaho-mark.svg" alt="" width={32} height={32} className="brand-logo" />
              <span className="site-title-short">DAAHO</span>
              <span className="site-title-long">Documenting Asian American Histories in Ohio</span>
            </Link>
            <div className="header-end">
              <MainNav submit={submit} />
              <ChineseScriptToggle />
            </div>
          </div>
          {/* Everyone signed in sees drafts on the website, so everyone signed in gets the bar that says so. */}
          {user && (
            <nav className="staff-bar" aria-label="Staff">
              <div className="wrap">
                <span className="staff-label">Staff</span>
                <span className="staff-who">
                  Signed in as {(user as User).name}. Drafts are shown.
                </span>
                <span className="staff-links">
                  {canReview && <Link href="/review/changes">Approve changes</Link>}
                  {/* Student workers (contributors) propose merges here; editors decide. */}
                  <Link href="/review/people">Review duplicates</Link>
                  {canReview && <Link href="/review/annotations">Review annotations</Link>}
                  <Link href="/admin">Admin</Link>
                  <SignOutButton />
                </span>
              </div>
            </nav>
          )}
        </header>
        <SectionNav />
        <main id="main" className="wrap">
          {children}
        </main>
        <footer className="site-footer">
          <div className="wrap footer-grid">
            <div className="footer-brand">
              <p className="footer-title">
                <span className="footer-logo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/daaho-mark.svg" alt="" width={36} height={36} />
                </span>
                DAAHO
              </p>
              <p>
                Documenting Asian American Histories in Ohio — letters, documents and photographs recording Asian
                American lives in Ohio, gathered by scholars, librarians, archivists and community partners.
              </p>
            </div>
            <nav aria-label="Explore" className="footer-links">
              <p className="footer-heading">Explore</p>
              <ul role="list">
                {EXPLORE.map(([href, label]) => (
                  <li key={href}>
                    <Link href={href}>{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
            <nav aria-label="Project" className="footer-links">
              <p className="footer-heading">Project</p>
              <ul role="list">
                {PROJECT.map(([href, label]) => (
                  <li key={href}>
                    <Link href={href}>{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <div className="wrap footer-fine">
            <p>
              Most item descriptions and transcriptions are generated with AI from the original scans. Each item page
              says which parts were written by people and which project staff have checked. Some documents contain
              language that is harmful.
            </p>
            <p>
              &copy; {new Date().getFullYear()} Miami University Libraries · Funded by the National Historical Publications
              and Records Commission (NHPRC) · <Link href="/signed-in">Staff sign-in</Link>
            </p>
          </div>
        </footer>
        {/* Visitor counts while the site is on Vercel: cookieless, and served from this site. Off on the
            library server, which has no Vercel endpoint, and for signed-in staff, so their own browsing
            does not count as visits. */}
        {process.env.VERCEL && !user && <Analytics />}
      </body>
    </html>
  )
}
