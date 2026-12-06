import { useEffect } from 'react'

// The service worker of the installable app (`platform/pwa.ts`, #576),
// registered once the page has loaded, so it never competes with the
// page's own requests. A browser without it (or a failed registration)
// just goes on without the offline page.

const register = () => {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}

/** Registers `/sw.js` after the page's `load`. */
export function useServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    if (document.readyState === 'complete') {
      register()
      return
    }
    window.addEventListener('load', register, { once: true })
    return () => window.removeEventListener('load', register)
  }, [])
}
