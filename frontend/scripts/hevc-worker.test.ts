import { runInNewContext } from 'node:vm'
import { expect, test } from 'vite-plus/test'
import { compactWorker } from './hevc-worker'

const library = (worker: string) =>
  `function embedded() {\n  const script = '${worker}';\n  return script;\n}\nembedded()`

test('the worker the library carries comes out smaller and does the same', () => {
  const worker = String.raw`// Adds.\nvar Decoder = (first, second) => {\n  /* It\'s "$&". */\n  const sum = first + second;\n  return sum + \'$&\';\n};\n`
  const before = String(runInNewContext(library(worker)))
  const after = String(runInNewContext(compactWorker(library(worker))))
  expect(after.length).toBeLessThan(before.length / 2)
  expect(after).not.toContain('Adds')
  // The WebAssembly glue finds it by its name.
  expect(runInNewContext(`${after};Decoder(1, 2)`)).toBe('3$&')
})

test('the build stops when there is no worker to compact, or one that does not parse', () => {
  expect(() => compactWorker('const script = read()')).toThrow('no worker')
  expect(() => compactWorker(library('var = ;'))).toThrow('did not compact')
})
