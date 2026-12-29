/** Whether `value` carries `key`, however many times it was encoded, in
 * capitals or not. */
function exposesKey(value: string, key?: string) {
  if (!key) return false
  const hidden = key.toLowerCase()
  // A player may decode a nested link again. Reject deeper nesting.
  for (let depth = 0; depth < 4; depth++) {
    if (value.toLowerCase().includes(hidden)) return true
    if (!/%[a-f0-9]{2}/i.test(value)) return false
    value = decodeURIComponent(value)
  }
  return true
}

const fixtureClip = (value: string, url: URL) =>
  /^http:\/\/localhost:\d+$/.test(process.env.APP_ORIGIN ?? '') &&
  /^http:\/\/localhost:\d+\/(?:fixture(?:-96|-wide-720|-wide-2160)?\.webm|medir-[A-Z]-\d+\.(?:mkv|mp4))$/.test(
    value,
  ) &&
  url.origin === process.env.GOOGLE_STUB_ORIGIN

/** The link of a file, when it is one to follow: HTTPS, and without the key of
 * the account it came from. */
export function directLink(value: unknown, key?: string) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && !fixtureClip(value, url)) return null
    if (url.username || url.password || url.hash) return null
    if ([value, url.href].some((link) => exposesKey(link, key))) return null
    return url.href
  } catch {
    return null
  }
}
