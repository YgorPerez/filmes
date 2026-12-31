// One file with the whole driver: node bundle.mjs <folder>
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
const root = resolve(import.meta.dirname, '../../..')
const { rolldown } = await import(
  process.env.ROLLDOWN ??
    createRequire(join(root, 'frontend/package.json')).resolve('rolldown')
)
const here = (name) => join(import.meta.dirname, name)
const stubs = here('support.ts')
const bundle = await rolldown({
  input: here('measure.ts'),
  platform: 'node',
  plugins: [
    {
      name: 'phone',
      resolveId(id) {
        if (
          id === '@playwright/test' ||
          id === '@filmes/engine' ||
          /\/(support|phone-pack)$/.test(id)
        )
          return stubs
      },
    },
  ],
})
await bundle.write({
  file: join(process.argv[2], 'measure.mjs'),
  format: 'esm',
  codeSplitting: false,
  minify: false,
})
