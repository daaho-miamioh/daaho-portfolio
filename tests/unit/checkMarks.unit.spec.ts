import { describe, expect, it } from 'vitest'

import { contextAround, locate } from '@/lib/anchors'
import { placeChecks } from '@/lib/checkMarks'

const text = '[page 1]\nDear Doctor Munns:\n\nI am handing you a letter just received from Huang together with a check. I judge that he has misinterpreted the bill.'

function mark(t: string, quote: string, note: string, nth = 0) {
  let start = -1
  for (let i = 0; i <= nth; i++) start = t.indexOf(quote, start + 1)
  return { quote, start, ...contextAround(t, start, start + quote.length), note }
}

describe('placeChecks', () => {
  it('places each mark on its words, in reading order', () => {
    const marks = [mark(text, 'Huang', 'Second AI reading: “Hwang”'), mark(text, 'Munns', 'Second AI reading: “Mums”')]
    expect(placeChecks(text, marks).map((p) => [text.slice(p.start, p.end), p.note])).toEqual([
      ['Munns', 'Second AI reading: “Mums”'],
      ['Huang', 'Second AI reading: “Hwang”'],
    ])
  })

  it('keeps a mark on its words when the text is corrected elsewhere', () => {
    const m = mark(text, 'Huang', 'Second AI reading: “Hwang”')
    const edited = text.replace('Dear Doctor Munns:', 'Dear Dr. [Doctor] O. O. Munns:')
    const [p] = placeChecks(edited, [m])
    expect(edited.slice(p.start, p.end)).toBe('Huang')
  })

  it('drops a mark once its own words are corrected', () => {
    const at = text.indexOf('the bill')
    const m = { quote: 'the', start: at, ...contextAround(text, at, at + 3), note: 'Second AI reading: “your”' }
    expect(placeChecks(text, [m])).toHaveLength(1)
    // "the bill" corrected to "your bill": the other "the"s in the letter must not take the mark
    expect(placeChecks(text.replace('the bill', 'your bill'), [m])).toEqual([])
  })

  it('joins overlapping marks and keeps both notes', () => {
    const a = mark(text, 'from Huang', 'Second AI reading: “from Hwang”')
    const b = mark(text, 'Huang', 'Catalog record: Huang, Chin-Wu')
    const placed = placeChecks(text, [a, b])
    expect(placed).toHaveLength(1)
    expect(placed[0].note).toBe('Second AI reading: “from Hwang” · Catalog record: Huang, Chin-Wu')
  })

  it('ignores anything that is not a list of marks', () => {
    expect(placeChecks(text, null)).toEqual([])
    expect(placeChecks(text, { quote: 'Huang' })).toEqual([])
    expect(placeChecks('', [mark(text, 'Huang', 'x')])).toEqual([])
  })
})

describe('locate with minContext', () => {
  it('behaves as before without it', () => {
    const at = text.indexOf('the bill')
    const m = { quote: 'the', start: at, ...contextAround(text, at, at + 3) }
    expect(locate(text.replace('the bill', 'your bill'), m)).not.toBeNull()
    expect(locate(text.replace('the bill', 'your bill'), m, 10)).toBeNull()
  })
})
