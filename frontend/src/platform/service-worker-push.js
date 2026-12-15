// What the service worker does with a web push and a click on its Aviso
// (#584, map #457). `pwa.ts` puts this file before `service-worker.js` in
// `/sw.js`. The daily sender (`notifications.ts`) sends JSON with the
// title, the body, the address the Aviso opens and its tag, one per
// Session and kind, so a newer Aviso of the Session replaces the older.

const ICON = '/icons/app-icon-192.png?finder'

/** Keeps the worker alive for `work`. A synthetic event (a test's) cannot
 * be extended, and the work runs anyway. */
function extend(event, work) {
  try {
    event.waitUntil(work)
  } catch {
    work.catch(() => {})
  }
}

/** The message of a push, or null when it is not one of ours. */
function messageOf(event) {
  try {
    const message = event.data?.json()
    return typeof message?.title === 'string' &&
      typeof message?.url === 'string'
      ? message
      : null
  } catch {
    return null
  }
}

/** A push arrived: the Aviso shows. */
self.addEventListener('push', (event) => {
  const message = messageOf(event)
  if (!message) return
  extend(
    event,
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: ICON,
      badge: ICON,
      tag: message.tag,
      lang: 'pt-BR',
      data: { url: message.url },
    }),
  )
})

/** The tab of this site to use: one already at `url`, else any. */
async function openAt(url) {
  const tabs = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  })
  const same = tabs.find((tab) => tab.url === url)
  if (same) return same.focus()
  // `navigate` refuses a tab this worker does not control.
  const moved = tabs[0] ? await tabs[0].navigate(url).catch(() => null) : null
  if (moved) return moved.focus().catch(() => moved)
  return self.clients.openWindow(url)
}

/** The Pessoa clicked an Aviso: its address opens, in a tab of the site
 * when there is one. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url
  if (typeof url !== 'string') return
  extend(event, openAt(new URL(url, self.location.origin).href))
})
