import { createServerFn } from '@tanstack/react-start'

/** The media libraries' notices, read on the server: the license texts reach
 * whoever opens the page and stay out of the client's JavaScript. */
export const readNotices = createServerFn({ method: 'GET' }).handler(
  async () => (await import('virtual:third-party-notices')).NOTICES,
)
