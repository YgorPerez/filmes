// The fixture's site for the measurements: `finder-fixture.ts`, with a login for the Casa of Bruno.
import { writeFileSync } from 'node:fs'
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'

if (isMainThread) {
  const { makeEngine, recommendSession, setHouseholdLogin } =
    await import('@filmes/engine')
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
  // Sessões of the Casa, whose votes the app opens in turn (#3482): each run spends one title.
  const sessions: string[] = []
  for (const other of ['iara', 'teo']) {
    const opened = await engine.run(
      recommendSession({
        attendees: ['bruno', other],
        count: 10,
        household: 'casa-do-bruno',
      }),
      { owner: 'bruno' },
    )
    if (opened.exitCode !== 0) throw new Error(JSON.stringify(opened.output))
    sessions.push(opened.output.session.id)
  }
  writeFileSync('/tmp/session', sessions.join('\n'))
  await engine.dispose()
}
