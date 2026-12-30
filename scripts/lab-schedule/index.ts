export type Evidence = 'passed' | 'failed' | 'incomplete'
export interface Scenario {
  id: string
  // Repository-relative files or directories, including shared dependencies.
  paths: readonly string[]
  long?: boolean
  mandatory: boolean
  run: () => Promise<Evidence>
  // Correct the evidence collection before repeating the observation.
  correctedRetry: () => Promise<Evidence>
}

function affected(scenarios: readonly Scenario[], changes: readonly string[]) {
  const selected = new Set<Scenario>()
  for (const change of changes) {
    const file = change.replaceAll('\\', '/')
    const matches = scenarios.filter(({ paths }) =>
      paths.some((path) => file === path || file.startsWith(path + '/')),
    )
    // One unknown dependency invalidates the narrower selection.
    if (!matches.length) return scenarios.slice()
    for (const match of matches) selected.add(match)
  }
  return changes.length ? [...selected] : scenarios.slice()
}

async function observe(run: Scenario['run']) {
  try {
    return await run()
  } catch {
    // Only expose the failure category. Runner errors can contain private paths.
    return 'runner-error' as const
  }
}

type Attempt = Awaited<ReturnType<typeof observe>>
interface Check {
  id: string
  mandatory: boolean
  state: 'queued' | 'running' | 'correcting' | 'pending' | 'passed' | 'failed'
  attempts: Attempt[]
}

async function execute(scenario: Scenario, check: Check) {
  check.state = 'running'
  let result = await observe(scenario.run)
  check.attempts.push(result)
  if (result === 'incomplete' || result === 'runner-error') {
    check.state = 'correcting'
    result = await observe(scenario.correctedRetry)
    check.attempts.push(result)
  }
  check.state = result === 'passed' || result === 'failed' ? result : 'pending'
}

function snapshot(checks: Check[], complete: boolean) {
  const failed = checks.some(({ state }) => state === 'failed')
  const missing = checks.some(
    ({ mandatory, state }) => mandatory && state !== 'passed',
  )
  return {
    complete,
    verdict: failed ? 'failed' : !complete || missing ? 'pending' : 'passed',
    checks: structuredClone(checks),
  } as const
}

// With a verified warm library, await first for interactive feedback and
// done for delivery. Runners must yield while waiting for external work.
export function scheduleLab(
  scenarios: readonly Scenario[],
  changes: readonly string[],
  concurrency = 2,
  feedbackMs = 60_000,
) {
  if (
    !Number.isSafeInteger(feedbackMs) ||
    feedbackMs < 1 ||
    feedbackMs > 60_000
  )
    throw new RangeError('Invalid feedback deadline')
  if (!Number.isSafeInteger(concurrency) || concurrency < 1)
    throw new RangeError('Invalid lab concurrency')
  if (
    !scenarios.length ||
    new Set(scenarios.map((s) => s.id)).size !== scenarios.length
  )
    throw new Error('Expected a nonempty lab with unique scenario IDs')

  const { promise: first, resolve } =
    Promise.withResolvers<ReturnType<typeof snapshot>>()
  const deadline = setTimeout(
    () => resolve(snapshot(checks, false)),
    feedbackMs,
  )
  const queue = affected(scenarios, changes).sort(
    (a, b) => Number(!!a.long) - Number(!!b.long),
  )
  const checks: Check[] = queue.map(({ id, mandatory }) => ({
    id,
    mandatory,
    state: 'queued',
    attempts: [],
  }))
  let next = 0
  async function worker() {
    while (next < queue.length) {
      const index = next++
      await execute(queue[index], checks[index])
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, queue.length) },
    worker,
  )
  const done = Promise.all(workers).then(() => {
    clearTimeout(deadline)
    const report = snapshot(checks, true)
    resolve(report)
    return report
  })
  return { first, done }
}
