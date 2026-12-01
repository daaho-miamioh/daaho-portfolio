/**
 * Chinese on the site in the reader's choice of characters: as written, Traditional or Simplified.
 * Decided with the PI on 2026-11-12, so the site does not choose one script for every reader. The
 * text is stored as written in the source; only what the browser shows changes.
 *
 * Only text marked as Chinese is converted: an element with `lang="zh…"`, such as an event's Chinese
 * name, or inside `data-chinese`, which marks a transcript whose language includes Chinese (see
 * convertsChinese in lib/lang.ts). Characters alone cannot tell Chinese from Japanese: a Japanese
 * card reading 東京都世田谷区 would become 东京都世田谷区, and the name 韓国併合 would become 韓國併合.
 * So Japanese and Korean are never converted, nor is any other Han text, such as a Chinese name
 * on an English letter, which stays as written.
 */

export type Script = 'original' | 'traditional' | 'simplified'
export type Convert = (text: string) => string

const HAN = /\p{Script=Han}/u
const KANA_OR_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
// Form fields hold what staff are editing; converting them would save the converted text.
const SKIP = 'textarea, input, select, option, script, style, noscript, [contenteditable], [data-script-keep]'

/** Whether the reader's choice applies to this text: Han characters, in text marked as Chinese. */
export function isConvertible(node: Text): boolean {
  const text = node.data
  if (!HAN.test(text) || KANA_OR_HANGUL.test(text)) return false
  const el = node.parentElement
  if (!el || el.closest(SKIP)) return false
  const lang = el.closest('[lang]')?.getAttribute('lang')?.toLowerCase() ?? ''
  if (lang.startsWith('zh')) return true
  if (lang.startsWith('ja') || lang.startsWith('ko')) return false
  return !!el.closest('[data-chinese]')
}

/**
 * The converted text, the same length as the original. Notes on a transcript point at character
 * offsets, and a visitor's selection is mapped back to the stored transcript by offset
 * (SuggestAnnotation), so a conversion that changed the length would point them at the wrong words.
 * OpenCC almost always converts character for character. Where a phrase does not, this converts the
 * text one character at a time, and keeps a character whose conversion is not one character.
 */
export function convertKeepingLength(convert: Convert, text: string): string {
  const whole = convert(text)
  if (whole.length === text.length) return whole
  let out = ''
  for (const ch of text) {
    const one = convert(ch)
    out += one.length === ch.length ? one : ch
  }
  return out
}

/** Text nodes this module changed: what they held, and what it put there. */
const changed = new WeakMap<Text, { original: string; shown: string }>()

/**
 * The text as stored. If the page has since replaced a converted node's text, as React does when
 * it renders new content, what is there now is the original.
 */
export function originalText(node: Text): string {
  const c = changed.get(node)
  return c && c.shown === node.data ? c.original : node.data
}

function textNodes(root: Node): Text[] {
  if (root.nodeType === Node.TEXT_NODE) return [root as Text]
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text)
  return out
}

/** Show the Chinese under `root` converted, or as written when `convert` is null. */
export function applyScript(root: Node, convert: Convert | null): void {
  for (const node of textNodes(root)) {
    const original = originalText(node)
    if (!convert || !isConvertible(node)) {
      if (node.data !== original) node.data = original
      changed.delete(node)
      continue
    }
    const shown = convertKeepingLength(convert, original)
    changed.set(node, { original, shown })
    if (node.data !== shown) node.data = shown
  }
}

/** Whether there is any Chinese under `root` that the choice applies to. */
export function hasChinese(root: Node): boolean {
  return textNodes(root).some(isConvertible)
}

const KEY = 'daaho:chinese-script'

/** The reader's earlier choice in this browser. Storage can be blocked or empty; then, as written. */
export function savedScript(): Script {
  try {
    const value = window.localStorage.getItem(KEY)
    return value === 'traditional' || value === 'simplified' ? value : 'original'
  } catch {
    return 'original'
  }
}

export function saveScript(script: Script): void {
  try {
    if (script === 'original') window.localStorage.removeItem(KEY)
    else window.localStorage.setItem(KEY, script)
  } catch {
    // Not remembered; the choice still applies to this page.
  }
}
