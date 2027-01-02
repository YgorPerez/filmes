// An agent's login on the site, with the Dono's authorization by a code: one that stays on the machine, or one for a
// single test (#4069). The steps are in `docs/agents/finder-login.md`. From the repository root:
//
//   node frontend/scripts/site-login.ts login <file>        # prints the link to send, then waits for the Dono
//   node frontend/scripts/site-login.ts link <file> <path>  # a link that signs a browser in and opens <path>
//   node frontend/scripts/site-login.ts approve <file> <code> <app>  # confirms a code this agent asked for
//   node frontend/scripts/site-login.ts timeline <file> <code> [--controls]  # anonymous playback evidence
//   node frontend/scripts/site-login.ts cohorts <file> [--mode <m>] [--version <n>] [--route <r>] [--opening <o>] [--controls]  # protected totals
//   node frontend/scripts/site-login.ts end <file>          # ends the access and deletes the file
//
// `lasting` in place of <file> is the machine's own login, which every session on it shares.
//
// `login` ends as soon as the Dono confirms, so an agent that ran it in the background is called back. The tokens go to
// <file> (mode 600), which each session keeps for itself outside the repository, and are never printed. The link of
// `link` opens once and by whoever has it: it goes to the test's browser and nowhere else. `approve` confirms only when
// the site shows that very code and <app> as the one that asks.
//
// `FILMES_MCP_ORIGIN` names another site. Plain `node`, no dependencies, like `mcp-token.ts`.

import { existsSync, rmSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import {
  deviceLogin,
  form,
  liveToken,
  load,
  realIo,
  save,
  type Io,
} from './mcp-token.ts'

const REPOSITORY = resolve(import.meta.dirname, '../..')
const LASTING = join(homedir(), '.config', 'filmes', 'agent-site-login.json')

async function login(io: Io) {
  if (io.file.startsWith(REPOSITORY + sep))
    throw new Error('keep the login file outside the repository')
  if (existsSync(io.file))
    throw new Error(`${io.file} already has a login: end it first`)
  save(
    io.file,
    await deviceLogin(io, {
      client:
        io.file === LASTING
          ? `Agente permanente (${hostname()})`
          : 'Agente de código, teste do site',
      scope: 'finder',
    }),
  )
  io.print('Autorizado.')
}

async function personal(io: Io, action: string, body: object) {
  const token = await liveToken(io)
  const tokens = load(io.file)
  if (token === null || !tokens) throw new Error('no login: run `login` first')
  const answer = await io.fetch(`${tokens.origin}/api/pessoal/${action}`, {
    redirect: 'error',
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!answer.ok) throw new Error(`the site answered ${answer.status}`)
  return { origin: tokens.origin, answer }
}

async function siteLink(io: Io, path: string) {
  const { origin, answer } = await personal(io, 'site', { path })
  return {
    origin,
    url: ((await answer.json()) as { url: string }).url,
  }
}

async function timeline(io: Io, code: string, controls: boolean) {
  const { answer } = await personal(io, 'diagnostico', { code, controls })
  io.print(JSON.stringify(await answer.json()))
}

/** What `cohorts` asks for, or undefined when it was not written right. The site knows which values exist. */
function cohortOf(argv: string[]) {
  const text = { type: 'string' } as const
  try {
    const { controls, version, ...filters } = parseArgs({
      args: argv,
      options: {
        mode: text,
        version: text,
        route: text,
        opening: text,
        controls: { type: 'boolean', default: false },
      },
    }).values
    const cohort = { ...filters, ...(version && { version: Number(version) }) }
    return { cohort, controls }
  } catch {
    // An option it does not have: the usage says which ones it has.
    return undefined
  }
}

async function cohorts(io: Io, asked: object) {
  const { answer } = await personal(io, 'diagnostico', asked)
  io.print(JSON.stringify(await answer.json()))
}

async function link(io: Io, path: string) {
  io.print((await siteLink(io, path)).url)
}

/** The value of a hidden field of the page, or undefined. */
const field = (page: string, name: string) =>
  [...page.matchAll(/<input\b[^>]*>/g)]
    .map(([input]) => input)
    .find((input) => input.includes(`name="${name}"`))
    ?.match(/\bvalue="([^"]*)"/)?.[1]

/** Confirms `code` as the Dono does on `/oauth/device`, in a session of the site that ends right after. */
async function approve(io: Io, code: string, app: string) {
  const { origin, url } = await siteLink(io, '/')
  const opened = await io.fetch(url, { redirect: 'manual' })
  const cookie = opened.headers
    .getSetCookie()
    .map((set) => set.split(';')[0])
    .join('; ')
  if (!cookie) throw new Error('the site did not sign this session in')
  try {
    const page = await io.fetch(
      `${origin}/oauth/device?${new URLSearchParams({ user_code: code })}`,
      { headers: { cookie }, redirect: 'manual' },
    )
    const html = await page.text()
    const person = field(html, 'pessoa')
    if (!page.ok || field(html, 'user_code') !== code || !person)
      throw new Error(`the site has no code ${code} waiting (${page.status})`)
    if (!html.includes(`<strong>${app}</strong>`))
      throw new Error(`the code ${code} is not of "${app}": not confirmed`)
    const household = field(html, 'casa')
    const done = await io.fetch(`${origin}/oauth/device`, {
      ...form({
        user_code: code,
        pessoa: person,
        ...(household && { casa: household }),
      }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin,
        cookie,
      },
      redirect: 'manual',
    })
    if (done.status !== 200)
      throw new Error(`the site did not confirm the code (${done.status})`)
    io.print('Confirmado.')
  } finally {
    const left = await io.fetch(`${origin}/auth/logout`, {
      method: 'POST',
      headers: { origin, cookie },
      redirect: 'manual',
    })
    if (left.status >= 400)
      io.warn(`site-login: the session stayed open (${left.status})`)
  }
}

/** The file goes only once the site ended the access, so a failed `end` can run again. */
async function end(io: Io) {
  const tokens = load(io.file)
  if (!tokens) throw new Error(`no login in ${io.file}`)
  const answer = await io.fetch(
    `${tokens.origin}/oauth/revoke`,
    form({ token: tokens.refresh_token, client_id: tokens.client_id }),
  )
  if (!answer.ok) throw new Error(`the site answered ${answer.status}`)
  rmSync(io.file)
  io.print('Acesso encerrado.')
}

export async function siteLogin(argv: string[], world: Io) {
  const [command, file, target, app] = argv
  const io = {
    ...world,
    file: file === 'lasting' ? LASTING : resolve(file ?? ''),
  }
  const asked = command === 'cohorts' ? cohortOf(argv.slice(2)) : undefined
  const run =
    file &&
    {
      login: () => login(io),
      link: () => link(io, target ?? '/'),
      approve: target && app ? () => approve(io, target, app) : undefined,
      timeline:
        target &&
        (argv.length === 3 || (argv.length === 4 && app === '--controls'))
          ? () => timeline(io, target, app === '--controls')
          : undefined,
      cohorts: asked && (() => cohorts(io, asked)),
      end: () => end(io),
    }[command ?? '']
  if (!run) {
    io.warn(
      'Usage: node frontend/scripts/site-login.ts login <file> | link <file> <path> | approve <file> <code> <app> | timeline <file> <code> [--controls] | cohorts <file> [--mode <m>] [--version <n>] [--route <r>] [--opening <o>] [--controls] | end <file>',
    )
    process.exitCode = 2
    return
  }
  await run().catch((error: unknown) => {
    io.warn(`site-login: ${String(error)}`)
    process.exitCode = 1
  })
}

if (import.meta.main) await siteLogin(process.argv.slice(2), realIo())
