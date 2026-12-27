import { runInNewContext } from 'node:vm'
import { expect, it } from 'vite-plus/test'
import { stripRoutePreloads, routeDependencies } from './route-preloads'

it('retains root preloads, route assets and other exports', () => {
  const code = stripRoutePreloads(`export const tsrStartManifest = () => ({
    routes: { __root__: {preloads:['entry']}, home: {preloads:['page'], assets:['css']} }
  })
  export const other = 1`)
  expect(
    runInNewContext(
      code.replaceAll('export const', 'const') +
        '\n;[tsrStartManifest(), other]',
    ),
  ).toEqual([
    {
      routes: { __root__: { preloads: ['entry'] }, home: { assets: ['css'] } },
    },
    1,
  ])
})

it('rejects an unfamiliar Start manifest', () => {
  expect(() => stripRoutePreloads('export default {}')).toThrow(
    /tsrStartManifest/,
  )
})

it('preloads the whole entry from HTML but only new assets on a route transition', () => {
  const route = [
    'assets/viewing-A8l3k_19.js',
    'assets/index-B002Kzz1.css',
    'assets/react-player-eC37gA92.js',
  ]
  const files = [
    'assets/index-a1234567.js',
    'assets/react-Ab0-Z1x2.js',
    'assets/vendor-b3_99999.js',
    'assets/rolldown-runtime-1v0FeemA.js',
    'assets/v-Jh45_92a.js',
    ...route,
  ]
  expect(routeDependencies(files, 'html')).toEqual(files)
  expect(routeDependencies(files, 'js')).toEqual(route)
})
