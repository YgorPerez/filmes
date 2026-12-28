import { Resvg, initWasm } from '@resvg/resvg-wasm'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { flagNames, flagSvg } from '../../packages/finder/language-flags.ts'
import {
  drawableSvg,
  REMOTE_ICONS,
} from '../../packages/finder/player-drawable.ts'
import { sealNames, sealSvg } from '../../packages/finder/prizes.ts'

const require = createRequire(import.meta.url)
await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')))
const icons = readFileSync(
  new URL('../src/ui/ds/icons.tsx', import.meta.url),
  'utf8',
)
const destination = process.argv[2]
function raster(name: string, svg: string, width: number) {
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: width } })
  writeFileSync(join(destination, name + '.png'), image.render().asPng())
  image.free()
}
const logo = readFileSync(
  new URL('../public/brand/finder.svg', import.meta.url),
  'utf8',
)
raster('finder', logo.replace('#1a1216', '#f6eff2'), 384)
raster('finder-light', logo, 384)
for (const name of [
  'today',
  'explore',
  'search',
  'you',
  'connect',
  'people',
  'film',
  'friends',
  'flag',
  // Para ver, in the TV's menu.
  'bookmark',
  // The vote's (packages/finder/vote-stage.tsx).
  'back',
  'check',
  'close',
  'eyeCheck',
  'more',
  'undo',
]) {
  const paths =
    name === 'connect'
      ? '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.75 18.25h2.5"/>'
      : icons
          .match(
            new RegExp(
              '  ' + name + ': (?:[(]\\s*<>([\\s\\S]*?)</>|(<path [^>]*/>))',
            ),
          )
          ?.slice(1)
          .find(Boolean)
  if (!paths) throw new Error('Missing icon ' + name)
  raster(
    name,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
      paths +
      '</svg>',
    96,
  )
}

// The star of a Nota (packages/finder/star-scale.tsx): its outline, and the
// filled one the scale cuts in halves.
const shape = (name: string) => {
  const path = icons
    .match(new RegExp(' {2}' + name + ': \\(\\s*(<path [^>]*/>)'))
    ?.at(1)
  if (!path) throw new Error('Missing icon ' + name)
  return path
}
const star = shape('star')
for (const [name, fill] of [
  ['star', 'none'],
  ['star-full', 'white'],
])
  raster(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 3 18 18" fill="${fill}" stroke="white" stroke-width="1.5" stroke-linejoin="round">${star}</svg>`,
    192,
  )

// Curtir and Comentar in Amigos (packages/finder/social-parts.tsx).
for (const [name, icon, fill] of [
  ['heart', 'heart', 'none'],
  ['heart-full', 'heart', 'white'],
  ['comment', 'comment', 'none'],
])
  raster(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fill}" stroke="white" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${shape(icon)}</svg>`,
    96,
  )

// The Android player's own, on the TV's remote (packages/finder/remote-player.tsx).
const drawables = new URL(
  '../../packages/finder/modules/finder-device/android/src/main/res/drawable/',
  import.meta.url,
)
for (const name of REMOTE_ICONS)
  raster(
    'player-' + name,
    drawableSvg(readFileSync(new URL(`player_${name}.xml`, drawables), 'utf8')),
    144,
  )

// The languages' in its panels (packages/finder/remote-panel.tsx).
for (const flag of flagNames) raster('flag-' + flag, flagSvg(flag), 112)

// The prizes' seals (packages/finder/title-prizes.tsx).
for (const seal of sealNames) raster('seal-' + seal, sealSvg(seal), 128)

// The countries' (packages/finder/country-flag.tsx), as wide as a card needs.
const countries = new URL('../public/flags/', import.meta.url)
for (const file of readdirSync(countries))
  raster(
    'country-' + file.replace(/\.svg$/, ''),
    readFileSync(new URL(file, countries), 'utf8'),
    360,
  )

raster(
  'scrim',
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="8"><defs><linearGradient id="fade"><stop stop-color="#130c10"/><stop offset="1" stop-color="#130c10" stop-opacity="0"/></linearGradient></defs><rect width="256" height="8" fill="url(#fade)"/></svg>',
  256,
)

// A translucent cut of the Finder mark for titles without artwork.
raster(
  'cover',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 180">
  <defs><linearGradient id="light" x2="0" y2="1"><stop stop-color="white" stop-opacity=".18"/><stop offset="1" stop-color="white" stop-opacity=".85"/></linearGradient></defs>
  <path fill="url(#light)" d="M0 67 67 0h53v44H39L0 83ZM0 102l39-39h81L81 102H39L0 141ZM0 160l39-39h42l-59 59H0Z"/>
</svg>`,
  360,
)
