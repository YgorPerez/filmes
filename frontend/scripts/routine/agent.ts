// The agent that repeats and fixes a Falha (#2933). A stranger decides what it looks at, so it runs where it can do
// nothing but change files: no login, no MCP server, no network but the model and the case's file. What it answers is one of
// three words, words of a fixed list, and a text that `gate.ts` reads before anyone else does.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { FAILURE_LACKS, type FailureLack } from '@filmes/engine/failure-words'
import { openGateway, PLACEHOLDER } from './gateway.ts'
import { discard, HOME, runInSandbox, type Sandbox } from './sandbox.ts'

const PORT = 3599
const TIMEOUT_MS = 90 * 60_000
const OUTCOMES = ['fixed', 'not_repeated', 'needs_owner'] as const

export type Outcome = {
  outcome: (typeof OUTCOMES)[number]
  lacking: FailureLack[]
  explanation: string
}

/** Why there is no outcome, in the script's words and never the agent's.
 * `limited`: the account that pays for the agent is over its limit. */
export type NoAnswer = { noAnswer: string; limited: boolean }

/** What the API answers to an account that is over a limit. */
const LIMITED = 429

const SCHEMA = {
  type: 'object',
  properties: {
    outcome: { enum: OUTCOMES },
    lacking: { type: 'array', items: { enum: FAILURE_LACKS } },
    explanation: { type: 'string', maxLength: 1500 },
  },
  required: ['outcome', 'lacking', 'explanation'],
  additionalProperties: false,
}

/** What the agent said, or null when it is not in the form. */
function outcomeOf(output: string): Outcome | null {
  try {
    const { structured_output: said } = JSON.parse(output) as {
      structured_output?: Partial<Outcome>
    }
    const outcome = OUTCOMES.find((word) => word === said?.outcome)
    if (outcome === undefined || !Array.isArray(said?.lacking)) return null
    return {
      outcome,
      lacking: FAILURE_LACKS.filter((word) => said.lacking!.includes(word)),
      explanation: String(said.explanation ?? '').slice(0, 1500),
    }
  } catch {
    return null
  }
}

/** The case's folder as the sandbox has it: a copy, without the report, which
 * goes in the prompt, or the ticket, which is the script's. */
function copyCase(from: string, report: number, sandbox: Sandbox) {
  // New each time: what ran before may have left a link in its place.
  const cases = join(sandbox.layer, 'case')
  discard(cases)
  const to = join(cases, String(report))
  mkdirSync(to, { recursive: true })
  const hosts: string[] = []
  for (const name of ['case.json', 'sources.json']) {
    const file = join(from, name)
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    writeFileSync(join(to, name), text)
    if (name === 'sources.json')
      for (const { url } of JSON.parse(text) as { url: string }[])
        hosts.push(`${new URL(url).hostname}:443`)
  }
  return { cases, hosts }
}

export type AgentRun = {
  sandbox: Sandbox
  /** Where `failures.ts` prepared the report. */
  folder: string
  report: number
  /** The report in fields of ours (`evidence.ts`), and what the case could not
   * match. */
  evidence: string
  /** Why the last try was not published. */
  feedback: string | null
  login: string
  /** The model's API and the program, which a test replaces. */
  api?: string
  claude?: string
}

const COMMAND = [
  'node',
  '/opt/routine/relay.ts',
  '/door/model',
  String(PORT),
  '/opt/routine/claude',
  '--print',
  '--output-format',
  'json',
  '--json-schema',
  JSON.stringify(SCHEMA),
  '--strict-mcp-config',
  '--no-session-persistence',
  // The sandbox is what holds it, not a list of commands.
  '--dangerously-skip-permissions',
  '--model',
  'opus',
  '--tools',
  'Bash,Edit,Read,Write',
]

const ENV = {
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${PORT}`,
  CLAUDE_CODE_OAUTH_TOKEN: PLACEHOLDER,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
  FILMES_FAILURES_DIR: `${HOME}/case`,
  HTTPS_PROXY: `http://127.0.0.1:${PORT}`,
  NO_PROXY: 'localhost,127.0.0.1',
  NODE_USE_ENV_PROXY: '1',
}

function promptOf(report: number, evidence: string, feedback: string | null) {
  const instructions = readFileSync(
    join(import.meta.dirname, 'prompt.md'),
    'utf8',
  ).replaceAll('{report}', String(report))
  return [
    instructions,
    ...(feedback === null
      ? []
      : [
          '## The last try\n\nIts changes are in the checkout. They were not published:\n',
          feedback,
        ]),
    '## The report\n',
    evidence,
  ].join('\n')
}

export async function runAgent({
  sandbox,
  folder,
  report,
  evidence,
  feedback,
  login,
  api,
  claude = join(homedir(), '.local', 'bin', 'claude'),
}: AgentRun): Promise<Outcome | NoAnswer> {
  const { cases, hosts } = copyCase(folder, report, sandbox)
  const door = join(sandbox.layer, 'door')
  discard(door)
  mkdirSync(door)
  const statuses: number[] = []
  const gateway = await openGateway({
    socket: join(door, 'model'),
    login,
    hosts,
    heard: (status) => statuses.push(status),
    ...(api !== undefined && { api }),
  })
  try {
    const { code, output } = await runInSandbox(sandbox, {
      command: COMMAND,
      env: ENV,
      readable: [
        [join(import.meta.dirname, 'relay.ts'), '/opt/routine/relay.ts'],
        [realpathSync(claude), '/opt/routine/claude'],
      ],
      writable: [
        [door, '/door'],
        [cases, `${HOME}/case`],
      ],
      input: promptOf(report, evidence, feedback),
      timeoutMs: TIMEOUT_MS,
    })
    const how = code === null ? 'out of time' : `exit ${code}`
    const last = statuses.at(-1)
    return (
      outcomeOf(output) ?? {
        noAnswer: `${how}, the model's last status: ${last ?? 'none'}`,
        limited: last === LIMITED,
      }
    )
  } finally {
    gateway.closeAllConnections()
    gateway.close()
  }
}
