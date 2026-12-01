const CODES: Record<string, string> = { english: 'en', japanese: 'ja', chinese: 'zh', korean: 'ko', thai: 'th' }

/** "English; Chinese (Mandarin)" -> ["english", "chinese"]. */
function languages(language: string | null | undefined): string[] {
  if (!language) return []
  return language
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .split(/\s*(?:;|,|\band\b)\s*/)
    .map((l) => l.trim())
    .filter(Boolean)
}

/** A `lang` attribute for a transcript, so screen readers pronounce it correctly. Mixed -> none. */
export function langAttr(language: string | null | undefined): string | undefined {
  const parts = languages(language)
  return parts.length === 1 ? CODES[parts[0]] : undefined
}

/**
 * Whether a reader's choice of Traditional or Simplified characters (lib/chineseScript.ts) may apply
 * to a transcript in these languages: Chinese, and neither Japanese nor Korean, whose kanji and hanja
 * cannot be told apart from Chinese characters by the text alone.
 */
export function convertsChinese(language: string | null | undefined): boolean {
  const parts = languages(language)
  return parts.includes('chinese') && !parts.includes('japanese') && !parts.includes('korean')
}
