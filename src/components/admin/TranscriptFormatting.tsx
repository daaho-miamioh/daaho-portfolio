'use client'

import { useField } from '@payloadcms/ui'

import { FormatButtons, FormatPreview } from '@/components/FormatButtons'

/** Payload's id for a field's input: the path with dots as double underscores. */
const inputId = (path: string) => `field-${path.replace(/\./g, '__')}`

/** Above the transcript's textarea in the admin: the Underline and Strike out buttons. */
export function TranscriptFormatButtons({ path, readOnly }: { path: string; readOnly?: boolean }) {
  return <FormatButtons targetId={inputId(path)} disabled={readOnly} variant="admin" />
}

/** Below it: the transcript as the site shows it, with real underline and strikethrough. */
export function TranscriptFormatPreview({ path }: { path: string }) {
  const { value } = useField<string>({ path })
  return <FormatPreview text={value ?? ''} variant="admin" />
}
