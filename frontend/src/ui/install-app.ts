// "Instalar o app" (#1302, map #1209): which way this browser installs the
// filmes, decided from what the browser says about itself. The installed
// app and the computer get nothing; an in-app browser (Instagram,
// WhatsApp, Facebook...) is sent to the real browser first, since none of
// them installs; Android takes the browser's own prompt when it gave one,
// else the steps in its menu; the iPhone and the iPad take the Share steps.
// Pure, so the test reads every path; `install-prompt.ts` feeds it.

/** The way this browser installs: none, the native prompt, the steps of
 * the Android menu or of the iPhone's Share, or "open it in the browser"
 * first, on each phone. */
export type InstallPath =
  | 'none'
  | 'prompt'
  | 'android-menu'
  | 'ios'
  | 'in-app-android'
  | 'in-app-ios'

/** A path that shows steps in the sheet (the prompt shows the browser's). */
export type StepsPath = Exclude<InstallPath, 'none' | 'prompt'>

/** What the browser says about itself. */
export interface BrowserTraits {
  readonly userAgent: string
  readonly maxTouchPoints: number
  /** Already the installed app (`display-mode: standalone`). */
  readonly standalone: boolean
  /** The browser gave its install prompt (`beforeinstallprompt`). */
  readonly prompt: boolean
}

const APPLE = /\b(iPhone|iPad|iPod)\b/u
// iPadOS asks for the desktop site and says Macintosh, with touch.
const MAC = /\bMacintosh\b/u
const ANDROID = /\bAndroid\b/u
// The apps that open links in a browser of their own: Facebook and
// Messenger (FBAN, FBAV, FB_IAB), Instagram, WhatsApp, Line, TikTok,
// LinkedIn, Snapchat, X, the Google app on the iPhone (GSA) and any
// Android WebView (`; wv)`).
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|\bLine\/|musical_ly|Bytedance|TikTok|LinkedInApp|Snapchat|Twitter|\bGSA\/|; wv\)/u

const isApple = ({ userAgent, maxTouchPoints }: BrowserTraits) =>
  APPLE.test(userAgent) || (MAC.test(userAgent) && maxTouchPoints > 1)

/** Whether the page is open inside another app's browser. */
export const isInAppBrowser = (userAgent: string) => IN_APP.test(userAgent)

export function installPath(browser: BrowserTraits): InstallPath {
  if (browser.standalone) return 'none'
  const apple = isApple(browser)
  const android = !apple && ANDROID.test(browser.userAgent)
  if (!apple && !android) return 'none'
  if (isInAppBrowser(browser.userAgent))
    return apple ? 'in-app-ios' : 'in-app-android'
  if (apple) return 'ios'
  return browser.prompt ? 'prompt' : 'android-menu'
}

/** The address that opens this page in Android's own browser from an
 * in-app one: an `intent:` URL with no package, so Android picks the
 * browser she uses. */
export function browserIntent(href: string): string {
  const url = new URL(href)
  const scheme = url.protocol.replace(/:$/u, '')
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${scheme};end`
}
