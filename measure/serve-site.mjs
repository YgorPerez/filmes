// Starts the built site of the tree this runs in (its `frontend`), over the engine's fixture, and prints its origin.
// Run from <tree>/frontend with E2E_PORT, E2E_GOOGLE_PORT and E2E_SPECS=home.e2e.ts.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const here = (file) => import(pathToFileURL(`${process.cwd()}/e2e/${file}`).href)
const { prepareRun } = await here('run.ts')
const { appEnv, preload, serverOf } = await here('servers.ts')
await prepareRun()
const file = 'home.e2e.ts'
const { origin, engine: folder } = serverOf(file)
// Ten years of watches, one film a quarter, so that her Estatísticas have the line of each month.
const { makeEngine, personSeen } = await import(createRequire(`${process.cwd()}/package.json`).resolve('@filmes/engine'))
const engine = makeEngine({ FILMES_CONFIG: `${folder}/config`, FILMES_DADOS: `${folder}/data`, FILMES_BANCO: `${folder}/filmes.sqlite`, FILMES_HOJE: '2026-11-20' })
const films = readFileSync('../tests/fixture/catalogo/filmes.csv', 'utf8').split('\n').filter((l) => /^tt\d+,/.test(l) && !/,show,/.test(l)).map((l) => l.split(',')[0])
let kept = 0
for (let i = 0; i < 40; i++) {
  const watched = `${2016 + (i >> 2)}-${String(1 + (i % 4) * 3).padStart(2, '0')}-10`
  const { exitCode } = await engine.run(personSeen({ person: 'bruno', film: films[i], source: 'página do filme', watched }), { owner: 'bruno' })
  if (exitCode === 0) kept++
}
console.log('watches kept', kept)
await engine.dispose()
const { CI: _c, TEST: _t, ...env } = process.env
spawn(process.execPath, ['e2e/fake-google.ts'], { env: { ...env, PORT: env.E2E_GOOGLE_PORT }, stdio: 'ignore' })
spawn(process.execPath, [...preload(file), '.output/server/index.mjs'], { env: { ...env, ...appEnv(file) }, stdio: ['ignore', 'ignore', 'inherit'] })
for (let i = 0; i < 900; i++) {
  const r = await fetch(origin + '/saude').catch(() => null)
  if (r?.ok && !(await r.text()).includes('aquecendo')) break
  await new Promise((done) => setTimeout(done, 100))
}
console.log('READY', origin)
setInterval(() => {}, 1e6)
