import type { TestedTvKind } from '@filmes/engine/tv-kinds'

/** NaN, below any version, when it says none. */
const versionIn = (userAgent: string, name: RegExp) =>
  Number((name.exec(userAgent) || [])[1])

/** The kind of TV whose path in the guide is this page (#4028); none when the
 * browser does not say, and it then proves nothing. That is a Fire TV with
 * Fire OS, whose path is the app, a Samsung or an LG from before 2020, and any
 * other maker. What it reads never leaves the page. */
export function tvKind(userAgent: string): TestedTvKind | undefined {
  // Vega OS says its first name, and Fire OS says Android.
  if (/\bKepler\b/.test(userAgent) && !/Android/.test(userAgent))
    return 'vega-os'
  const samsung = /SMART-TV/i.test(userAgent)
  // Tizen 5.5 and webOS 5, with Chromium 68, are the ones of 2020.
  if (samsung && versionIn(userAgent, /Tizen (\d+\.\d+)/) >= 5.5)
    return 'samsung-lg'
  const lg = /Web0S/.test(userAgent)
  if (lg && versionIn(userAgent, /Chrome\/(\d+)/) >= 68) return 'samsung-lg'
  return undefined
}
