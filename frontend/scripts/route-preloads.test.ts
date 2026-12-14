import { runInNewContext } from 'node:vm'
import { expect, it } from 'vite-plus/test'
import { stripRoutePreloads } from './route-preloads'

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
