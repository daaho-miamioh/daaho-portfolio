import { Converter } from 'opencc-js'

const HAN = /\p{Script=Han}/u

let convert: { traditional: (s: string) => string; simplified: (s: string) => string } | null = null

/**
 * A search as typed, plus its Traditional and Simplified forms when it has Chinese characters, so a
 * reader finds 清華 by typing 清华, and the other way round. Chinese is stored as written, and readers
 * may be shown it in either script (components/ChineseScriptToggle.tsx). Server only: the
 * dictionaries are large.
 */
export function scriptVariants(q: string): string[] {
  if (!HAN.test(q)) return [q]
  convert ??= { traditional: Converter({ from: 'cn', to: 'tw' }), simplified: Converter({ from: 'tw', to: 'cn' }) }
  return [...new Set([q, convert.traditional(q), convert.simplified(q)])]
}
