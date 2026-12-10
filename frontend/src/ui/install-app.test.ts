// "Instalar o app" (#1302): which path each platform gets.
import { describe, expect, it } from 'vite-plus/test'
import { browserIntent, installPath, type BrowserTraits } from './install-app'

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 357.0.0.0',
  whatsappIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.1',
  facebookIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0]',
  desktop:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

const on = (
  userAgent: string,
  traits: Partial<BrowserTraits> = {},
): BrowserTraits => ({
  userAgent,
  maxTouchPoints: 0,
  standalone: false,
  prompt: false,
  ...traits,
})

describe('installPath', () => {
  it('opens the browser prompt on Android when it gave one', () => {
    expect(installPath(on(UA.android, { prompt: true }))).toBe('prompt')
  })

  it('says where the menu item is on Android without the prompt', () => {
    expect(installPath(on(UA.android))).toBe('android-menu')
  })

  it('gives the Share steps on the iPhone, and on the iPad that says Macintosh', () => {
    expect(installPath(on(UA.iphone))).toBe('ios')
    expect(installPath(on(UA.ipad, { maxTouchPoints: 5 }))).toBe('ios')
  })

  it('sends an in-app browser to the real one first', () => {
    expect(installPath(on(UA.instagramAndroid, { prompt: true }))).toBe(
      'in-app-android',
    )
    expect(installPath(on(UA.whatsappIphone))).toBe('in-app-ios')
    expect(installPath(on(UA.facebookIphone))).toBe('in-app-ios')
  })

  it('hides it in the installed app and on the computer', () => {
    expect(
      installPath(on(UA.android, { standalone: true, prompt: true })),
    ).toBe('none')
    expect(installPath(on(UA.iphone, { standalone: true }))).toBe('none')
    expect(installPath(on(UA.desktop, { prompt: true }))).toBe('none')
    expect(installPath(on(UA.ipad))).toBe('none')
  })
})

it('opens the same page in the browser Android picks', () => {
  expect(browserIntent('https://cinema.temestudo.cloud/voce?a=1')).toBe(
    'intent://cinema.temestudo.cloud/voce?a=1#Intent;scheme=https;end',
  )
})
