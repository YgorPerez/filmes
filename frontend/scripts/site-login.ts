// An agent's login on the site for one test (#4069), with the Dono's authorization by a code. The steps are in
// `docs/agents/finder-login.md`. From the repository root:
//
//   node frontend/scripts/site-login.ts login <file>        # prints the link to send, then waits for the Dono
//   node frontend/scripts/site-login.ts link <file> <path>  # a link that signs a browser in and opens <path>
//   node frontend/scripts/site-login.ts end <file>          # ends the access and deletes the file
//
// `login` ends as soon as the Dono confirms, so an agent that ran it in the background is called back. The tokens go to
// <file> (mode 600), which each session keeps for itself outside the repository, and are never printed. The link of
// `link` opens once and by whoever has it: it goes to the test's browser and nowhere else.
//
// `FILMES_MCP_ORIGIN` names another site. Plain `node`, no dependencies, like `mcp-token.ts`.

import { existsSync, rmSync } from 'node:fs'
import { resolve, sep } from 'node:path'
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

async function login(io: Io) {
  if (io.file.startsWith(REPOSITORY + sep))
    throw new Error('keep the login file outside the repository')
  if (existsSync(io.file))
    throw new Error(`${io.file} already has a login: end it first`)
  save(
    io.file,
    await deviceLogin(io, {
      client: 'Agente de código, teste do site',
      scope: 'finder',
    }),
  )
  io.print('Autorizado.')
}

async function link(io: Io, path: string) {
  const token = await liveToken(io)
  const tokens = load(io.file)
  if (token === null || !tokens) throw new Error('no login: run `login` first')
  const answer = await io.fetch(`${tokens.origin}/api/pessoal/site`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ path }),
  })
  if (!answer.ok) throw new Error(`the site answered ${answer.status}`)
  io.print(((await answer.json()) as { url: string }).url)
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
  const [command, file, path] = argv
  const io = { ...world, file: resolve(file ?? '') }
  const run =
    file &&
    {
      login: () => login(io),
      link: () => link(io, path ?? '/'),
      end: () => end(io),
    }[command ?? '']
  if (!run) {
    io.warn(
      'Usage: node frontend/scripts/site-login.ts login <file> | link <file> <path> | end <file>',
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
