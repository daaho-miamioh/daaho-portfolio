import fs from 'node:fs'

import { describe, expect, it } from 'vitest'

import { citationParts } from '@/lib/sourceCitation'

const plain = (c: string) => citationParts(c).map((p) => p.text).join('')
const linked = (c: string) => citationParts(c).filter((p) => p.linked).map((p) => p.text).join('')
const italic = (c: string) => citationParts(c).filter((p) => p.italic).map((p) => p.text).join('')

describe('citationParts', () => {
  it('links the bracketed words and sets starred words in italics', () => {
    const c = 'Kim, Michael. (2022). [Colonial Korea]. *Oxford Research Encyclopedia of Asian History*.'
    expect(plain(c)).toBe('Kim, Michael. (2022). Colonial Korea. Oxford Research Encyclopedia of Asian History.')
    expect(linked(c)).toBe('Colonial Korea')
    expect(italic(c)).toBe('Oxford Research Encyclopedia of Asian History')
  })

  it('allows italics inside the linked words', () => {
    const c = 'U.S. Department of State. [*Foreign Relations of the United States, 1910*: Treaty of Annexation].'
    expect(linked(c)).toBe('Foreign Relations of the United States, 1910: Treaty of Annexation')
    expect(italic(c)).toBe('Foreign Relations of the United States, 1910')
  })

  it('links a citation with no brackets whole, and leaves stray marks as typed', () => {
    expect(citationParts('A reference work')).toEqual([{ text: 'A reference work', italic: false, linked: true }])
    expect(plain('A note* and an open [bracket')).toBe('A note* and an open [bracket')
  })
})

describe('data/context-events.json', () => {
  const events = JSON.parse(fs.readFileSync('data/context-events.json', 'utf8')) as {
    title: string; summary: string; sources: { citation: string; url: string }[]
  }[]
  it('has whole sentences within the length limit, and a link with words for every source', () => {
    expect(events).toHaveLength(33)
    for (const e of events) {
      expect(e.summary, e.title).toMatch(/\.$/)
      expect(e.summary.length, e.title).toBeLessThanOrEqual(700)
      expect(e.sources.length, e.title).toBeGreaterThanOrEqual(3)
      for (const s of e.sources) {
        expect(linked(s.citation), s.citation).not.toBe('')
        expect(plain(s.citation)).not.toMatch(/[[\]*]/)
        expect(s.url).toMatch(/^https:\/\//)
        expect(s.url).not.toContain('utm_')
      }
    }
  })
})
