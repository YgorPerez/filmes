// The device label of an Inscrição de aviso (#578): the browser and the
// system from the user agent, "Chrome no Android", so the Pessoa tells her
// browsers apart on Meu gosto. Unknown parts fall back to "Navegador".

/** First match wins: Edge and Samsung Internet also say Chrome, and
 * Chrome also says Safari. */
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bEdg(e|A|iOS)?\//, 'Edge'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bOPR\//, 'Opera'],
  [/\b(Firefox|FxiOS)\//, 'Firefox'],
  [/\b(Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
]

/** iPhone and iPad before Mac, Android before Linux. */
const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b|\bMacintosh\b/, 'Mac'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bLinux\b/, 'Linux'],
]

const first = (
  agent: string,
  table: ReadonlyArray<readonly [RegExp, string]>,
): string | null => table.find(([pattern]) => pattern.test(agent))?.[1] ?? null

/** "Chrome no Android" from a user agent; "Navegador" when the browser is
 * unknown, without " no ..." when the system is. */
export const deviceLabel = (userAgent: string): string => {
  const browser = first(userAgent, BROWSERS) ?? 'Navegador'
  const system = first(userAgent, SYSTEMS)
  return system === null ? browser : `${browser} no ${system}`
}
