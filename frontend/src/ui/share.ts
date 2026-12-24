/** What to say after sharing: nothing, that it was copied, or that the link
 * is there to copy by hand. */
export type Shared = 'ready' | 'copied' | 'manual'

/** Shares, or copies when the browser has no sheet or the page may not
 * open one (an iframe without `web-share`); what to say after. */
export async function shareOrCopy(data: {
  title: string
  text: string
  url: string
}): Promise<Shared> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data)
      return 'ready'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return 'ready'
    }
  }
  try {
    await navigator.clipboard.writeText(`${data.text} ${data.url}`)
    return 'copied'
  } catch {
    return 'manual'
  }
}
