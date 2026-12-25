// The fixture's site for the measurements: `finder-fixture.ts`, with a login for the Casa of Bruno.
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'

if (isMainThread) {
  const { makeEngine, setHouseholdLogin } = await import('@filmes/engine')
  const engine = makeEngine({
    FILMES_CONFIG: process.env.FILMES_CONFIG!,
    FILMES_DADOS: process.env.DATA_REPO_PATH!,
    FILMES_BANCO: process.env.FILMES_DATABASE!,
    FILMES_HOJE: '2026-11-20',
  })
  const login = await engine.run(
    setHouseholdLogin('casa-do-bruno', 'salabruno', 'medida1234'),
    { owner: 'bruno' },
  )
  console.log('login of the Casa', login.exitCode)
  await engine.dispose()
}
