import { expect, test } from 'vite-plus/test'
import { tvKind } from './tv-kind'

const webkit = 'AppleWebKit/537.36 (KHTML, like Gecko)'

// The strings each maker publishes. Vega OS's is the one of its web view.
test.each([
  [
    'vega-os',
    `Mozilla/5.0 (Linux; Kepler 1.1; AFTCA002 user/1234; wv) ${webkit} Mobile Chrome/132.0.6834.209 Safari/537.36`,
  ],
  [
    'samsung-lg',
    `Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) ${webkit} SamsungBrowser/3.0 Chrome/69.0.3497.106 TV Safari/537.36`,
  ],
  [
    'samsung-lg',
    `Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) ${webkit} 130.0.6723.116/10.0 TV Safari/537.36`,
  ],
  [
    'samsung-lg',
    `Mozilla/5.0 (Web0S; Linux/SmartTV) ${webkit} Chrome/68.0.3440.106 Safari/537.36 WebAppManager`,
  ],
  // Before 2020.
  [
    undefined,
    `Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) ${webkit} SamsungBrowser/2.2 Chrome/63.0.3239.84 TV Safari/537.36`,
  ],
  [
    undefined,
    `Mozilla/5.0 (Web0S; Linux/SmartTV) ${webkit} Chrome/53.0.2785.34 Safari/537.36 WebAppManager`,
  ],
  // Fire OS, whose path is the app.
  [
    undefined,
    `Mozilla/5.0 (Linux; Android 9; AFTKA Build/PS7633) ${webkit} Silk/108.4.6 like Chrome/108.0.5359.220 Safari/537.36`,
  ],
  [
    undefined,
    `Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2) ${webkit} Chrome/120.0.0.0 Safari/537.36`,
  ],
  [undefined, `Mozilla/5.0 (X11; Linux x86_64) ${webkit} Chrome/140.0.0.0`],
])('%s: %s', (kind, userAgent) => {
  expect(tvKind(userAgent)).toBe(kind)
})
