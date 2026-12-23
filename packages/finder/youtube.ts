const YOUTUBE =
  /^https:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{6,20})$|^https:\/\/youtu\.be\/([\w-]{6,20})$/

/** The YouTube video id of a trailer link the server sent, or null. */
export function youtubeId(trailer: string | null | undefined) {
  const match = trailer ? YOUTUBE.exec(trailer) : null
  return match ? (match[1] ?? match[2] ?? null) : null
}
