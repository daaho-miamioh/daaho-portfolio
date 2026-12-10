import { describe, expect, it } from 'vitest'

import { displayDate, sortableDate } from '@/lib/dates'

describe('dates', () => {
  it('handles the three precisions the pipeline emits', () => {
    expect(displayDate('1923-10-15')).toBe('October 15, 1923')
    expect(displayDate('1938-01')).toBe('January 1938')
    expect(displayDate('1976')).toBe('1976')
    expect(sortableDate('1938-01')).toBe('1938-01-01')
    expect(sortableDate('1976')).toBe('1976-01-01')
  })

  it('treats a missing date as undated rather than guessing', () => {
    expect(displayDate(null)).toBe('Undated')
    expect(sortableDate(null)).toBeNull()
    expect(sortableDate('circa 1940')).toBeNull()
  })

  it('reads a Mini MAP range from its start, and shows both ends', () => {
    expect(sortableDate('1996-05-25–1996-05-26')).toBe('1996-05-25')
    expect(sortableDate('1910–1920')).toBe('1910-01-01')
    expect(sortableDate('1996-05-25-1996-05-26')).toBeNull()
    expect(displayDate('1996-05-25–1996-05-26')).toBe('May 25–26, 1996')
    expect(displayDate('2011-05-21–2011-06-02')).toBe('May 21 – June 2, 2011')
    expect(displayDate('1940-12-30–1941-01-02')).toBe('December 30, 1940 – January 2, 1941')
    expect(displayDate('1910–1920')).toBe('1910–1920')
    expect(displayDate('1938-01–1938-03')).toBe('January 1938 – March 1938')
  })
})
