// Native Node 24 entry point for a disposable local collector. Server sources
// use extensionless Vite imports. Resolve those only while loading the replay.
//
// #5353 / #5772: run this in a local .cjs collector after all requests finish.
// Use one disposable Node process per episode, with no concurrent requests.
// Supply the actual Finder base for address filtering. For each verified pair
// reuse a numeric provider slot and scope (settings, access and time window).
// Pass null scope if uncertain, complete: false for partial responses, and
// one entry per numbering actually queried. Never derive trust from a row URL.
//
// const { pairedInventory, measurePlayback } = require(require('node:path').resolve(
//   repo, 'frontend/scripts/paired-inventory-node.ts'))
// const entry = async (response, provider, scope, variant) => ({
//   provider, scope, variant, complete: response.ok,
//   streams: response.ok ? (await response.json()).streams : [],
//   // Only for a verified Torrentio endpoint. MediaFusion uses 'mediafusion'.
//   urlContract: { provider: 'torrentio', origin: new URL(response.url).origin },
// })
// Optional: collect(client, targetCache, mark) primes or resets, calls
// mark('intent'), mark('selected'), etc. at first observation, and returns
// Run evidence (paired-playback.ts). Never log the raw playback array.
// const playback = await measurePlayback(collect)
// const report = await pairedInventory({
//   playback,
//   media: { film, season, episode, from: 0 }, ranking: { language: 'ja', debrid: false },
//   finder: [{ ...await entry(finderReply, 1, 1, 'canonical'), base }],
//   desktop: [await entry(desktopReply, 1, 1, 'canonical')],
// })
// console.log(JSON.stringify(report))
//
// Counts follow input order. Link and pack overlaps use raw rows. File
// overlaps use Finder's ranked inventory and Desktop's pre-UI listing.
// Neither one establishes playback, audio or subtitle availability.
export {
  deliveryScope,
  measurePlayback,
  compareExperiment,
  comparePlayback,
} from './paired-playback.ts'
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import type { pairedInventory as replay } from './paired-inventory.ts'

export const pairedInventory: typeof replay = async (pair) => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.ts')) return next(url, context)
      const source = readFileSync(new URL(url), 'utf8')
      return {
        format: 'module',
        shortCircuit: true,
        source: stripTypeScriptTypes(source, { mode: 'transform' }),
      }
    },
    resolve(specifier, context, next) {
      if (/^(?:\.\.?|#)\//.test(specifier) && !specifier.endsWith('.ts'))
        return next(specifier + '.ts', context)
      return next(specifier, context)
    },
  })
  const { pairedInventory } = await import('./paired-inventory.ts').finally(
    () => hooks.deregister(),
  )
  return pairedInventory(pair)
}
