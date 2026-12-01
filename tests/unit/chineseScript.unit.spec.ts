// @vitest-environment jsdom
import { Converter } from 'opencc-js'
import { beforeEach, describe, expect, it } from 'vitest'

import { applyScript, convertKeepingLength, hasChinese, originalText } from '@/lib/chineseScript'
import { scriptVariants } from '@/lib/chineseVariants'
import { convertsChinese, langAttr } from '@/lib/lang'

const toSimplified = Converter({ from: 'tw', to: 'cn' })
const toTraditional = Converter({ from: 'cn', to: 'tw' })

let main: HTMLElement
beforeEach(() => {
  document.body.innerHTML = `<main id="main">
    <div data-chinese="">
      <p id="zh">我們讀的時候這裡特別有歷史的。</p>
      <p id="mixed">SPEAKER: Thanksgiving week. INTERPRETER: 這個禮拜也是感恩節的週末</p>
      <p id="kana">関東大震災について</p>
      <textarea id="edit">這裡</textarea>
    </div>
    <span id="event" lang="zh">卢沟桥事变</span>
    <span id="ja" lang="ja">韓国併合</span>
    <span id="ko" lang="ko">한일병합 韓日倂合</span>
    <p id="card">笠井重治 [Kasai Jiuji] 東京都世田谷区松原町</p>
    <p id="en">Letter to President Hughes</p>
  </main>`
  main = document.getElementById('main')!
})

const text = (id: string) => document.getElementById(id)!.textContent

describe('applyScript', () => {
  it('converts text marked as Chinese, and leaves Japanese, Korean, unmarked text and form fields as written', () => {
    applyScript(main, toSimplified)
    expect(text('zh')).toBe('我们读的时候这里特别有历史的。')
    expect(text('mixed')).toBe('SPEAKER: Thanksgiving week. INTERPRETER: 这个礼拜也是感恩节的周末')
    expect((document.getElementById('edit') as HTMLTextAreaElement).value).toBe('這裡')
    expect(text('kana')).toBe('関東大震災について')
    expect(text('ja')).toBe('韓国併合')
    expect(text('ko')).toBe('한일병합 韓日倂合')
    // An English-language item can carry Japanese with no kana; characters alone cannot tell.
    expect(text('card')).toBe('笠井重治 [Kasai Jiuji] 東京都世田谷区松原町')
    expect(text('en')).toBe('Letter to President Hughes')
    applyScript(main, toTraditional)
    expect(text('event')).toBe('盧溝橋事變')
  })

  it('goes back to the text as written, and from one script to the other', () => {
    applyScript(main, toSimplified)
    applyScript(main, toTraditional)
    expect(text('zh')).toBe('我們讀的時候這裡特別有歷史的。')
    applyScript(main, null)
    expect(text('zh')).toBe('我們讀的時候這裡特別有歷史的。')
  })

  it('reports the stored text for a converted node', () => {
    applyScript(main, toSimplified)
    const node = document.getElementById('zh')!.firstChild as Text
    expect(node.data).toBe('我们读的时候这里特别有历史的。')
    expect(originalText(node)).toBe('我們讀的時候這裡特別有歷史的。')
  })

  it('treats text the page has since replaced as the new original', () => {
    applyScript(main, toSimplified)
    const node = document.getElementById('zh')!.firstChild as Text
    node.data = '清華學校'
    expect(originalText(node)).toBe('清華學校')
    applyScript(node, toSimplified)
    expect(node.data).toBe('清华学校')
    applyScript(main, null)
    expect(node.data).toBe('清華學校')
  })
})

describe('convertKeepingLength', () => {
  it('falls back to one character at a time when a conversion changes the length', () => {
    const lengthening = (s: string) => (s.length > 1 ? `${s}!` : s === '們' ? '们' : s === '鬱' ? '郁郁' : s)
    expect(convertKeepingLength(lengthening, '我們鬱')).toBe('我们鬱')
  })
})

describe('hasChinese', () => {
  it('is false for a page with no text marked as Chinese', () => {
    document.querySelector('[data-chinese]')!.remove()
    document.getElementById('event')!.remove()
    expect(hasChinese(main)).toBe(false)
  })
  it('is true for a page with Chinese', () => {
    expect(hasChinese(main)).toBe(true)
  })
})

describe('convertsChinese and langAttr', () => {
  it('converts a transcript whose languages include Chinese, but not with Japanese or Korean', () => {
    expect(convertsChinese('English; Chinese (Mandarin)')).toBe(true)
    expect(convertsChinese('Chinese')).toBe(true)
    expect(convertsChinese('English')).toBe(false)
    expect(convertsChinese('Chinese; Japanese')).toBe(false)
    expect(convertsChinese(null)).toBe(false)
  })
  it('reads a language with a dialect in brackets', () => {
    expect(langAttr('Chinese (Mandarin)')).toBe('zh')
    expect(langAttr('English; Chinese (Mandarin)')).toBeUndefined()
    expect(langAttr('Japanese')).toBe('ja')
  })
})

describe('scriptVariants', () => {
  it('adds the other script for Chinese, and leaves other searches alone', () => {
    expect(scriptVariants('清华')).toEqual(['清华', '清華'])
    expect(scriptVariants('清華')).toEqual(['清華', '清华'])
    expect(scriptVariants('Upham')).toEqual(['Upham'])
  })
})
