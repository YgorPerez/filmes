// The Android player's icons (`res/drawable/player_*.xml`) as SVG, for the
// TV's remote on the phone to wear the same ones (#3764): the build draws them
// into the APK (`frontend/scripts/finder-assets.ts`), and the Storybook shows them.

/** Those the remote uses, by the name of their file. */
export const REMOTE_ICONS = [
  'replay',
  'play',
  'pause',
  'next',
  'volume',
  'muted',
  'speech',
  'tracks',
  'list',
  'quality',
  'details',
  'options',
] as const

/** Its paths, filled in white: no group and no line, which these lack. */
export function drawableSvg(xml: string) {
  const side = /viewportWidth="(\d+)"/.exec(xml)?.[1]
  const paths = [...xml.matchAll(/<path\s[^>]*>/g)].map(([path]) => ({
    d: /pathData="([^"]+)"/.exec(path)?.[1],
    alpha: /fillAlpha="([^"]+)"/.exec(path)?.[1] ?? '1',
  }))
  if (!side || paths.length === 0 || paths.some(({ d }) => !d))
    throw new Error('Not a drawable of filled paths')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" fill="white">` +
    paths
      .map(({ d, alpha }) => `<path d="${d}" fill-opacity="${alpha}"/>`)
      .join('') +
    '</svg>'
  )
}
