import type { Plugin } from 'vite-plus'

const factory = 'export const tsrStartManifest = () =>'

// Change the manifest shared by SSR and hydration so both render the same head.
export function stripRoutePreloads(code: string) {
  if (!code.includes(factory)) {
    throw new Error('Unexpected tsrStartManifest factory in TanStack Start')
  }
  return `${code.replace(factory, 'const fullManifest = () =>')}
export const tsrStartManifest = () => {
  const manifest = fullManifest()
  for (const [id, route] of Object.entries(manifest.routes))
    if (id !== '__root__') delete route.preloads
  return manifest
}`
}

export function routePreloads(): Plugin {
  return {
    name: 'strip-route-preloads',
    enforce: 'post',
    applyToEnvironment: (environment) => environment.name === 'ssr',
    transform: {
      filter: { id: /^\0tanstack-start-manifest:v$/ },
      handler: stripRoutePreloads,
    },
  }
}

// The entry and its three static imports are already loaded by the time a
// route opens. Keep the HTML preloads, styles and route-specific JS intact.
const initial =
  /^assets\/(?:index|v|vendor|react|rolldown-runtime)-[\w-]{8}\.js$/

export function routeDependencies(files: string[], host: 'html' | 'js') {
  return host === 'html' ? files : files.filter((file) => !initial.test(file))
}
