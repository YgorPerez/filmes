import { useEffect } from 'react'
import { captureInstallPrompt } from './install-prompt'

// The service worker of the installable app (`platform/pwa.ts`, #576),
// registered once the page has loaded, so it never competes with the
// page's own requests. A browser without it (or a failed registration)
// just goes on without the offline page. The install prompt the browser
// offers once the worker is in is kept from here on, for "Instalar o app"
// (#1302).

const register = () => {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}

/** Registers `/sw.js` after the page's `load`, and keeps the browser's
 * install prompt. */
export function useServiceWorker() {
  useEffect(captureInstallPrompt, [])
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
