'use client'

import { useEffect, useRef, useState } from 'react'

import { applyScript, hasChinese, savedScript, saveScript, type Convert, type Script } from '@/lib/chineseScript'

// Loaded only when a reader asks for a conversion: the dictionaries are large (to Traditional, about 1 MB).
// Traditional follows Taiwan's standard characters (為, 裡), which readers know, rather than OpenCC's own
// (爲, 裏). Characters only: words are never swapped for regional vocabulary.
const loading: Partial<Record<Script, Promise<Convert>>> = {}
function converter(script: 'traditional' | 'simplified'): Promise<Convert> {
  loading[script] ??=
    script === 'traditional'
      ? import('opencc-js/cn2t').then((m) => m.Converter({ from: 'cn', to: 'tw' }))
      : import('opencc-js/t2cn').then((m) => m.Converter({ from: 'tw', to: 'cn' }))
  return loading[script]
}

const OPTIONS: { value: Script; label: string; lang: string }[] = [
  { value: 'original', label: '原文', lang: 'zh' },
  { value: 'traditional', label: '繁體', lang: 'zh-Hant' },
  { value: 'simplified', label: '简体', lang: 'zh-Hans' },
]

/**
 * The reader's choice of Chinese characters, shown only on pages with Chinese text (see
 * lib/chineseScript.ts). The choice is remembered in this browser and applies to every page.
 */
export function ChineseScriptToggle() {
  // Nothing is rendered until the page is found to have Chinese, after hydration, so reading the
  // browser's storage here cannot make the server and client render differ.
  const [script, setScript] = useState<Script>(() => (typeof window === 'undefined' ? 'original' : savedScript()))
  const [present, setPresent] = useState(false)
  const convert = useRef<Convert | null>(null)

  useEffect(() => {
    const main = document.getElementById('main')
    if (!main) return
    let cancelled = false
    let timer: number | undefined
    const check = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setPresent(hasChinese(main)), 150)
    }
    // New content (another page, a transcript opened) is shown in the chosen script as it arrives.
    // Changing a node's text here fires the observer again, but the second pass finds nothing to change.
    const observer = new MutationObserver((records) => {
      let added = false
      for (const r of records) {
        if (r.type === 'characterData') applyScript(r.target, convert.current)
        else
          r.addedNodes.forEach((n) => {
            added = true
            applyScript(n, convert.current)
          })
      }
      if (added) check()
    })
    observer.observe(main, { childList: true, subtree: true, characterData: true })
    ;(script === 'original' ? Promise.resolve(null) : converter(script))
      .then((c) => {
        if (cancelled) return
        convert.current = c
        applyScript(main, c)
      })
      // Offline, or the dictionary failed to load: the text stays as written.
      .catch(() => {})
      .finally(() => {
        if (!cancelled) check()
      })
    return () => {
      cancelled = true
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [script])

  if (!present) return null
  return (
    <div className="script-toggle" role="group" aria-label="Chinese characters" aria-describedby="script-toggle-note">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.lang}
          aria-pressed={script === o.value}
          onClick={() => {
            setScript(o.value)
            saveScript(o.value)
          }}
        >
          {o.label}
        </button>
      ))}
      <span id="script-toggle-note" className="visually-hidden">
        Chinese text as written in the source, or converted automatically to Traditional or Simplified characters.
      </span>
    </div>
  )
}
