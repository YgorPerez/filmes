import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

/** The site's own address (`https://...`): the configured origin, else the
 * request's. A link preview needs every address whole (`og:url`,
 * `og:image`, #1994), and a page's share link too (#1175). */
const readSiteOrigin = createServerFn({ method: 'GET' }).handler(async () => {
  const { serverEnv } = await import('#/platform/server-env')
  return serverEnv().APP_ORIGIN ?? new URL(getRequest().url).origin
})

/** The site's address: the server's on the server, the browser's own once
 * the page is there. */
export const siteOrigin = async (): Promise<string> =>
  typeof window === 'undefined' ? readSiteOrigin() : window.location.origin
