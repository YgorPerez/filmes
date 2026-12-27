// The one short note of a subtitle in Legenda (#3549), the same on the site and in the app (`subtitleNote` in
// SubtitleList.kt). Which lines Legenda has is language-lines.ts.

import type { SubtitleOrigin } from './subtitles.ts'

/** What sets a track apart, in one short note: forced or image, then why it
 * fits what plays, the surest reason first. None for one found only by the
 * title. */
export function subtitleNote({
  origin,
  forced,
  image,
  synced,
  sameRelease,
}: {
  origin: SubtitleOrigin
  forced?: boolean
  image?: boolean
  synced?: boolean
  sameRelease?: boolean
}) {
  if (forced) return image ? 'forçada em imagem' : 'forçada'
  if (image) return 'imagem'
  if (origin === 'hash') return 'combina com este arquivo'
  if (synced) return 'sincronizada'
  if (sameRelease) return 'mesmo lançamento'
  return origin === 'embedded' ? 'embutida' : undefined
}
