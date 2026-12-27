// Before the weekly update publishes (`weekly-publish.ts`), waits until no
// deploy runs or waits (#4075). Both publish in the `deploy` concurrency group,
// where a deploy that arrives cancels whatever waits there: a burst of pushes
// deploys only the newest, and it also took the weekly publication's place.
// Here nobody can take it, since this job is in no group, and the publication
// then finds the group free. A push in the seconds between the two may still
// win: the workflow comes back here, and after its last try opens the issue.
//
//   GH_TOKEN=… GITHUB_REPOSITORY=<owner/name> node frontend/scripts/weekly-turn.ts
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { spawnTool, type Tool } from './weekly-run.ts'

const BETWEEN_LOOKS_MS = 30_000

/** 3 hours. After them it goes to the group anyway, to wait there. */
const LOOKS = 360

/** How many deploys have not ended, or why GitHub did not say. */
function deploysNow(
  run: Tool,
  env: Record<string, string | undefined>,
): number | string {
  const { status, stdout, stderr } = run(
    'gh',
    [
      'api',
      `repos/${env.GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?per_page=50`,
      '--jq',
      '[.workflow_runs[] | select(.status != "completed")] | length',
    ],
    { env: { PATH: env.PATH, HOME: env.HOME, GH_TOKEN: env.GH_TOKEN } },
  )
  const count = stdout.trim()
  if (status === 0 && /^\d+$/.test(count)) return Number(count)
  const code = /HTTP (\d{3})/.exec(stderr)?.[1]
  return code ? `GitHub answered ${code}` : 'GitHub did not answer'
}

/** Whether the deploys ended, within the time it waits. */
export async function waitForTurn({
  env,
  run,
  wait,
  say,
}: {
  env: Record<string, string | undefined>
  run: Tool
  wait: (ms: number) => Promise<void>
  say: (line: string) => void
}): Promise<boolean> {
  let before: number | string | undefined
  for (let look = 1; look <= LOOKS; look += 1) {
    if (look > 1) await wait(BETWEEN_LOOKS_MS)
    const now = deploysNow(run, env)
    if (now === 0) {
      say('No deploy runs or waits.')
      return true
    }
    if (now !== before)
      say(typeof now === 'number' ? `Deploys before it: ${now}.` : `${now}.`)
    before = now
  }
  say('The deploys did not end in 3 hours: it goes to wait among them.')
  return false
}

if (import.meta.main)
  await waitForTurn({
    env: process.env,
    run: spawnTool,
    wait: (ms) => new Promise((ready) => setTimeout(ready, ms)),
    say: (line) => console.log(`[weekly] ${line}`),
  })
