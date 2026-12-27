// The wait of the weekly publication for the deploys (#4075), with a fake
// GitHub.
import { expect, it } from 'vite-plus/test'
import { waitForTurn } from './weekly-turn.ts'

/** Waits over a GitHub that says these in turn, the last one for good. */
async function waiting(...answers: readonly (number | 'HTTP 502' | '')[]) {
  const left = [...answers]
  const said: string[] = []
  let waited = 0
  const free = await waitForTurn({
    env: { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 'gh-token', VPS_HOST: 'no' },
    run(command, args, { env }) {
      expect([command, args[1]]).toEqual([
        'gh',
        'repos/o/r/actions/workflows/deploy.yml/runs?per_page=50',
      ])
      expect(Object.keys(env)).not.toContain('VPS_HOST')
      const answer = left.length > 1 ? left.shift()! : left[0]!
      return typeof answer === 'number'
        ? { status: 0, stdout: `${answer}\n`, stderr: '' }
        : { status: 1, stdout: '', stderr: `gh: words (${answer})` }
    },
    async wait(ms) {
      waited += ms
    },
    say: (line) => said.push(line),
  })
  return { free, waited, said }
}

it('goes at once when no deploy runs or waits', async () => {
  expect(await waiting(0)).toEqual({
    free: true,
    waited: 0,
    said: ['No deploy runs or waits.'],
  })
})

it('waits out a burst of deploys, and an answer GitHub does not give', async () => {
  expect(await waiting(2, 2, 'HTTP 502', '', 1, 0)).toEqual({
    free: true,
    waited: 150_000,
    said: [
      'Deploys before it: 2.',
      'GitHub answered 502.',
      'GitHub did not answer.',
      'Deploys before it: 1.',
      'No deploy runs or waits.',
    ],
  })
})

it('stops waiting after 3 hours', async () => {
  const { free, waited, said } = await waiting(1)
  expect(free).toBe(false)
  expect(waited).toBeLessThanOrEqual(3 * 60 * 60_000)
  expect(waited).toBeGreaterThan(2.9 * 60 * 60_000)
  expect(said).toHaveLength(2)
})
