// The filmes MCP for Claude Code without its OAuth (#781, research #551).
// Claude Code signs in to a remote server only with a loopback redirect,
// which a phone's browser can't reach; our device flow (#433) can. Two
// commands, from the repository root:
//
//   node frontend/scripts/mcp-token.ts login     # once: open the link on any device
//   node frontend/scripts/mcp-token.ts headers   # Claude Code's `headersHelper`
//
// `login` registers a device-only client, prints the link and the code,
// polls `/oauth/token` and keeps the tokens in `~/.config/filmes/mcp-token.json`
// (mode 600, outside the repository). `headers` prints
// `{"Authorization":"Bearer …"}`, refreshing first when the access token has
// less than 5 minutes left; the refresh rotates the refresh token, so a lock
// file keeps two sessions starting together from both spending it. With no
// file or a refused refresh it prints `{}` and a hint on stderr, and Claude
// Code falls back to its own OAuth.
//
// `FILMES_MCP_ORIGIN` names another site (the default is the live one) and
// `FILMES_MCP_LOGIN_FILE` another file. Claude Code strips from a project
// helper's environment every variable whose name has TOKEN, KEY or AUTH in
// it, so neither name does.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips, and no dependencies.

import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const DEFAULT_ORIGIN = 'https://finder.temestudo.cloud'
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
/** The access token is refreshed when it has less than this left. */
const MARGIN_MS = 5 * 60_000
/** A lock older than this was left by a helper that died: Claude Code gives
 * up on a helper after 10 seconds. */
const STALE_LOCK_MS = 15_000
const LOCK_RETRY_MS = 100
const HINT =
  'filmes MCP: run `node frontend/scripts/mcp-token.ts login` to sign in.'

/** What `login` keeps and `headers` reads. */
export type TokenFile = {
  origin: string
  client_id: string
  refresh_token: string
  access_token: string
  /** Epoch milliseconds. */
  expires_at: number
}

/** The script's world: the site, the file, the network, the clock, the
 * wait between polls and the terminal. */
export type Io = {
  origin: string
  file: string
  fetch: typeof fetch
  now: () => number
  wait: (ms: number) => Promise<void>
  print: (line: string) => void
  warn: (line: string) => void
}

/** An answer of the authorization server: tokens, or an RFC 6749 error. */
type Answer = {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

const form = (values: Record<string, string>) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(values),
})

/** The tokens of a `/oauth/token` answer, to keep. */
const tokenFile = (
  io: Io,
  origin: string,
  clientId: string,
  answer: Answer,
): TokenFile => ({
  origin,
  client_id: clientId,
  refresh_token: String(answer.refresh_token),
  access_token: String(answer.access_token),
  expires_at: io.now() + Number(answer.expires_in) * 1000,
})

/** Written whole (a new file renamed over the old), readable only by its
 * owner. */
function save(file: string, tokens: TokenFile) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const next = `${file}.${process.pid}.new`
  writeFileSync(next, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 })
  chmodSync(next, 0o600)
  renameSync(next, file)
}

export function load(file: string): TokenFile | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as TokenFile
  } catch {
    return null
  }
}

/** The device flow (RFC 8628) up to the tokens, saved. Throws on a refusal. */
export async function login(io: Io) {
  const { origin } = io
  const registered = await io.fetch(`${origin}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Claude Code (mcp-token)',
      grant_types: [DEVICE_GRANT, 'refresh_token'],
      token_endpoint_auth_method: 'none',
    }),
  })
  const client = (await registered.json()) as Record<string, string>
  if (!registered.ok)
    throw new Error(`register: ${client.error} ${client.error_description}`)
  const clientId = client.client_id!
  const started = await io.fetch(
    `${origin}/oauth/device_authorization`,
    form({
      client_id: clientId,
      scope: 'mcp offline_access',
      resource: `${origin}/mcp`,
    }),
  )
  const device = (await started.json()) as Record<string, string | number>
  if (!started.ok)
    throw new Error(`device: ${device.error} ${device.error_description}`)
  io.print(
    `Abra em qualquer aparelho e confirme com a conta Google de um Dono:\n\n  ${device.verification_uri_complete}\n\nCódigo: ${device.user_code}\n`,
  )
  let interval = Number(device.interval) * 1000
  for (;;) {
    await io.wait(interval)
    const polled = await io.fetch(
      `${origin}/oauth/token`,
      form({
        grant_type: DEVICE_GRANT,
        device_code: String(device.device_code),
        client_id: clientId,
      }),
    )
    const answer = (await polled.json()) as Answer
    if (polled.ok) {
      save(io.file, tokenFile(io, origin, clientId, answer))
      io.print(`Pronto: o token ficou em ${io.file}.`)
      return
    }
    if (answer.error === 'slow_down') interval += 5000
    else if (answer.error !== 'authorization_pending')
      throw new Error(`${answer.error}: ${answer.error_description}`)
  }
}

/** Holds the lock file around `body`. A lock left by a dead helper is taken
 * over once it is stale. */
async function locked<T>(io: Io, body: () => Promise<T>) {
  const lock = `${io.file}.lock`
  mkdirSync(dirname(lock), { recursive: true, mode: 0o700 })
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx', 0o600))
      break
    } catch {
      let age = 0
      try {
        // The file system's clock, not the injected one.
        age = Date.now() - statSync(lock).mtimeMs
      } catch {
        continue
      }
      if (age > STALE_LOCK_MS) rmSync(lock, { force: true })
      else await io.wait(LOCK_RETRY_MS)
    }
  }
  try {
    return await body()
  } finally {
    rmSync(lock, { force: true })
  }
}

/** A live access token: the saved one, or a refreshed one. Null with no
 * login or a refused refresh. */
export async function liveToken(io: Io) {
  const fresh = (tokens: TokenFile | null) =>
    tokens !== null && tokens.expires_at - io.now() > MARGIN_MS
  const first = load(io.file)
  if (!first) return null
  if (fresh(first)) return first.access_token
  return locked(io, async () => {
    // Another session may have refreshed while this one waited.
    const tokens = load(io.file)
    if (!tokens) return null
    if (fresh(tokens)) return tokens.access_token
    const origin = tokens.origin || io.origin
    try {
      const response = await io.fetch(
        `${origin}/oauth/token`,
        form({
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
          client_id: tokens.client_id,
        }),
      )
      const answer = (await response.json()) as Answer
      if (!response.ok) {
        io.warn(`filmes MCP: refresh refused (${answer.error}).`)
        return null
      }
      const next = tokenFile(io, origin, tokens.client_id, answer)
      save(io.file, next)
      return next.access_token
    } catch (error) {
      // The site is down: the old token, while it lasts.
      io.warn(`filmes MCP: refresh failed (${String(error)}).`)
      return tokens.expires_at > io.now() ? tokens.access_token : null
    }
  })
}

/** Claude Code's `headersHelper`: one JSON line, `{}` when there is no
 * token to give. */
export async function headers(io: Io) {
  const token = await liveToken(io)
  if (token === null) io.warn(HINT)
  io.print(
    JSON.stringify(token === null ? {} : { Authorization: `Bearer ${token}` }),
  )
}

/** The real world, from the environment. */
export function realIo(): Io {
  return {
    origin: (process.env.FILMES_MCP_ORIGIN ?? DEFAULT_ORIGIN).replace(
      /\/$/,
      '',
    ),
    file:
      process.env.FILMES_MCP_LOGIN_FILE ??
      join(homedir(), '.config', 'filmes', 'mcp-token.json'),
    fetch,
    now: Date.now,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    print: (line) => console.log(line),
    warn: (line) => console.error(line),
  }
}

/** The command line: `login` or `headers`. A `headers` that fails still
 * prints `{}`, so Claude Code goes on to its OAuth. */
export async function main(argv: string[], io: Io) {
  const command = argv[0]
  if (command === 'login')
    await login(io).catch((error: unknown) => {
      io.warn(`filmes MCP: ${String(error)}`)
      process.exitCode = 1
    })
  else if (command === 'headers')
    await headers(io).catch((error: unknown) => {
      io.warn(`filmes MCP: ${String(error)}`)
      io.print('{}')
    })
  else {
    io.warn('Usage: node frontend/scripts/mcp-token.ts login|headers')
    process.exitCode = 2
  }
}

if (import.meta.main) await main(process.argv.slice(2), realIo())
