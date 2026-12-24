// node frontend/scripts/brand.ts — regenerate the Finder artwork from the
// hand-drawn mark. Only the lettering uses a font, outlined for TV.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { initWasm, Resvg } from '@resvg/resvg-wasm'

const root = join(import.meta.dirname, '..')
const output = join(root, 'public')
const mark = readFileSync(join(output, 'brand/mark.svg'), 'utf8')
const font = readFileSync(
  join(root, 'src/fonts/archivo-condensed-latin-800.ttf'),
)
await initWasm(
  readFileSync(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))),
)

function png(svg: string, width: number, background?: string) {
  const source = new Resvg(svg, {
    background,
    fitTo: { mode: 'width', value: width },
  })
  const image = source.render()
  const bytes = image.asPng()
  image.free()
  source.free()
  return bytes
}

// An ICO directory followed by the three PNGs, smallest first.
function favicon() {
  const sizes = [16, 32, 48]
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  const images = sizes.map((size, index) => {
    const data = png(mark, size)
    const entry = 6 + 16 * index
    header[entry] = size
    header[entry + 1] = size
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(data.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += data.length
    return data
  })
  return Buffer.concat([header, ...images])
}

writeFileSync(join(output, 'favicon.svg'), mark)
writeFileSync(join(output, 'favicon.ico'), favicon())

// The maskable F stays inside the central circle (radius 40%).
const canvas = '#130c10'
function icon(size: number, inset: number) {
  const edge = 16 + 2 * inset
  return png(
    mark.replace('0 0 16 16', `-${inset} -${inset} ${edge} ${edge}`),
    size,
    canvas,
  )
}

for (const size of [192, 512])
  writeFileSync(join(output, `brand/app-icon-${size}.png`), icon(size, 1))
writeFileSync(join(output, 'brand/apple-touch-icon.png'), icon(180, 1))
const maskable = icon(512, 5)
writeFileSync(join(output, 'brand/app-icon-maskable-512.png'), maskable)
writeFileSync(join(output, 'brand/tv/launcher.png'), maskable)

const lettering = new Resvg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 112"><text x="80" y="97" font-family="Archivo Condensed" font-size="114" font-weight="800">inder</text></svg>',
  { font: { fontBuffers: [font] } },
)
const outline = /<path [^>]*d="([^"]+)"/u.exec(lettering.toString())?.[1]
lettering.free()
if (!outline) throw new Error('Missing Archivo outline')
// Align the folded F with the ascender and baseline of "inder".
const ribbon = mark
  .trim()
  .replace('<svg ', '<svg x="-14" y="9" width="96" height="96" ')
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 112">
  <style>@media (prefers-color-scheme: dark) { #name { fill: #f6eff2 } }</style>
  ${ribbon}
  <path id="name" fill="#1a1216" d="${outline}"/>
</svg>
`
writeFileSync(join(output, 'brand/finder.svg'), logo)

// Centre the 320×112 wordmark at 280×98 on the dark TV canvas.
const banner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
  <g transform="translate(20 41) scale(.875)">
    ${ribbon}
    <path fill="#f6eff2" d="${outline}"/>
  </g>
</svg>`
writeFileSync(join(output, 'brand/tv/banner.png'), png(banner, 320, canvas))
