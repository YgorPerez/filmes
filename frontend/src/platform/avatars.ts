import { AVATAR_PNG_SIZE, avatarOf } from '@filmes/finder/avatars'

// The Avatar gallery's files (#1951): the SVGs of `ui/avatars/`, bundled into the server as text, served as they are
// to a browser and drawn to a PNG for the phone and the TV, whose image view draws no SVG. An address the gallery's
// registry (`@filmes/finder/avatars`) does not list is a 404, so nothing else of the bundle is reachable by name.
// Server only: the routes import it inside their handler.

const FILES = import.meta.glob<string>('../ui/avatars/**/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** Each file's Avatar id: its path under `ui/avatars/`, without `.svg`. */
export const AVATAR_FILES: ReadonlyMap<string, string> = new Map(
  Object.entries(FILES).map(([path, svg]) => [
    path.replace(/^\.\.\/ui\/avatars\//, '').replace(/\.svg$/, ''),
    svg,
  ]),
)

/** A day: an Avatar keeps its id when it is redrawn, so not for ever. */
const CACHE = 'public, max-age=86400'

const missing = () =>
  new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })

/** `GET /avatares/<id>.svg` or `.png`. */
export async function serveAvatar(path: string): Promise<Response> {
  const match = /^(.+)\.(svg|png)$/.exec(path)
  const id = match?.[1]
  const svg = id && avatarOf(id) ? AVATAR_FILES.get(id) : undefined
  if (!match || !svg) return missing()
  if (match[2] === 'svg')
    return new Response(svg, {
      headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': CACHE },
    })
  const { drawCard } = await import('./card-image')
  try {
    const { bytes } = await drawCard(svg, {
      type: 'png',
      keep: true,
      width: AVATAR_PNG_SIZE,
    })
    return new Response(bytes, {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': CACHE },
    })
  } catch (error) {
    console.error('avatar: drawing failed', error)
    return new Response(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}
