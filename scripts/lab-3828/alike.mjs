import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const repo = 'C:/Users/Administrator/.t3/worktrees/filmes/db-pull-windows',
  E = 'C:/filmes-eval-3822',
  at = (p) => import(pathToFileURL(join(repo, 'packages/engine/src', p)).href)
const { makeEngine } = await at('index.ts'),
  { listSimilarity } = await at('evaluation/evaluate.ts'),
  { Environment } = await at('runtime/EngineError.ts'),
  { Sqlite } = await at('sqlite/Sqlite.ts')
const { Effect } = await import(
  pathToFileURL(join(repo, 'packages/engine/node_modules/effect/dist/index.js'))
    .href
)
const engine = makeEngine(
  {
    FILMES_BANCO: `${E}/db-3824/filmes.sqlite`,
    FILMES_CATALOGO: `${E}/catalog`,
    FILMES_AVALIACOES: `${E}/out-lab`,
    FILMES_HOJE: '2026-12-26',
    FILMES_CONFIG: join(repo, 'config'),
    FILMES_VERSOES: join(repo, 'config/catalog-versions.json'),
  },
  { nightly: false },
)
const start = Date.now()
const r = await engine.run(
  Effect.gen(function* () {
    const env = yield* Environment
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const similar = listSimilarity(
            db,
            env.weights.similar,
            env.weights.model_tags,
          ),
          out = []
        for (const s of [30, 31]) {
          const { rows } = JSON.parse(
              readFileSync(`${E}/dump-${s}.check.json`, 'utf8'),
            ),
            d = []
          let a = 0,
            b = 0
          for (const x of rows) {
            const t = yield* similar(x.today),
              n = yield* similar(x.next)
            a += t
            b += n
            d.push(n - t)
            if (d.length % 250 === 0)
              console.error(
                s,
                d.length,
                Math.round((Date.now() - start) / 1000) + 's',
              )
          }
          const m = d.reduce((p, q) => p + q) / d.length,
            v = d.reduce((p, q) => p + (q - m) ** 2, 0) / (d.length - 1)
          out.push(
            `seed ${s} n ${d.length} today ${((100 * a) / d.length).toFixed(2)} new ${((100 * b) / d.length).toFixed(2)} change ${(100 * m).toFixed(3)} ± ${(196 * Math.sqrt(v / d.length)).toFixed(3)}`,
          )
        }
        return out
      }),
    )
  }),
)
console.log(r.output)
await engine.dispose()
