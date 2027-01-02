// The local server of the lab app (#5892): the manual fixture
// (`finder-fixture.ts`, with its ports), and the invented Casa that the app
// enters by itself.
//
//   node --import ./e2e/finder-lab.ts .output/server/index.mjs
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'

if (isMainThread) {
  const { prepareLabCasa } = await import('./lab-casa.ts')
  const { DATA_REPO_PATH, FILMES_DATABASE } = process.env
  await prepareLabCasa({
    ...process.env,
    FILMES_DADOS: DATA_REPO_PATH,
    FILMES_BANCO: FILMES_DATABASE,
  })
  process.send?.('lab-ready')
  console.log('fixture: the lab app enters by itself')
}
