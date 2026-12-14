import {
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
  type Mutation,
  type Result,
} from './form-post'
import { setResponseHeader } from '@tanstack/react-start/server'
import {
  accountDeletion,
  deleteMyAccount,
  restoreMyData,
  type Engine,
  type Outcome,
  type RestoreReport,
} from '@filmes/engine'
import {
  ACCOUNT_DELETED,
  ACCOUNT_DELETION_PAGE,
  type AccountDeletionError,
} from '#/content/paths'
import { authFromEnvironment } from './auth'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { requestAccount, serverEnv } from './server-env'
import { Trakt, traktOptions } from './trakt'
import { randomUUID } from 'node:crypto'
import { MY_DATA_PAGE } from '#/content/my-taste-tabs'
import type { RestoreRefusal } from '#/content/operations'

// "Excluir minha conta" (#606): the confirmation page's data and its POST.
// The engine deletes her data (`deleteMyAccount`); then the app takes the
// rest out of auth.sqlite: her Trakt connection (the token revoked on
// Trakt first), every login and MCP grant of the Conta. The browser lands
// on the login page, logged out. Server only.

/** What the page shows before she types her handle; null when the engine
 * refuses (the git store, no Conta). */
export async function appAccountDeletion(owner: Owner) {
  const outcome = await appEngine().run(accountDeletion, {
    owner: owner.person,
  })
  return outcome.exitCode === 0 ? outcome.output : null
}

const back = (error: AccountDeletionError) =>
  destination(`${ACCOUNT_DELETION_PAGE}?erro=${error}`)

export async function serveAccountDeletion(request: Request, confirm: string) {
  const { owner, origin } = await identity(request)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  // The login found her Conta (`auth.ts`); the engine runs as it.
  const account = requestAccount()
  if (account === undefined) return back('indisponivel')

  const outcome = await appEngine().run(deleteMyAccount({ confirm }), {
    owner: poster.person,
  })
  if (outcome.exitCode !== 0) {
    const { reason } = outcome.output.error
    if (reason === 'wrong_handle') return back('handle')
    if (reason === 'git_store') return back('indisponivel')
    return back(failureOf(outcome))
  }

  const trakt = traktOptions(serverEnv())
  if (trakt) await new Trakt(trakt).disconnect(poster)
  const clear = authFromEnvironment().eraseAccount({
    account,
    email: poster.email,
    people: outcome.output.people,
  })
  setResponseHeader('Set-Cookie', clear)
  return destination(`/entrar?${ACCOUNT_DELETED}`)
}

// "Restaurar de um pacote" (#642, map #461): the ZIP of "Baixar meus
// dados" sent back. The upload is a dry run (`restoreMyData` with
// `dryRun`): the ZIP waits here, in the process, under a random token
// bound to her Conta, while Meu gosto shows what it would bring; the
// confirm restores that same ZIP and forgets it. A restart or half an hour
// forgets it too, and the confirm then says to send it again. Server
// only.

/** The engine's restore of a Conta. */
export type RestoreSource = (input: {
  account: string
  zip: Uint8Array
  dryRun: boolean
  author: { name: string; email: string }
}) => Promise<Outcome<RestoreReport>>

const restoreFromEngine =
  (engine: Engine): RestoreSource =>
  ({ account, zip, dryRun, author }) =>
    engine.run(restoreMyData({ account, zip, dryRun, author }))

const LIFETIME_MS = 30 * 60 * 1000

/** The uploads waiting for their confirm, by token. */
export class PendingRestores {
  readonly #uploads = new Map<
    string,
    { account: string; zip: Uint8Array; report: RestoreReport; at: number }
  >()

  constructor(
    private readonly now: () => number = Date.now,
    private readonly most = 20,
  ) {}

  /** Keeps the upload for `account`; gives its token. */
  keep(account: string, zip: Uint8Array, report: RestoreReport): string {
    this.#forgetOld()
    while (this.#uploads.size >= this.most) {
      const [oldest] = this.#uploads.keys()
      if (oldest === undefined) break
      this.#uploads.delete(oldest)
    }
    const token = randomUUID()
    this.#uploads.set(token, { account, zip, report, at: this.now() })
    return token
  }

  /** What the upload would bring, for its own Conta only. */
  preview(account: string, token: string): RestoreReport | null {
    return this.#find(account, token)?.report ?? null
  }

  /** The upload's ZIP, forgotten as it is taken. */
  take(account: string, token: string): Uint8Array | null {
    const found = this.#find(account, token)
    if (found === null) return null
    this.#uploads.delete(token)
    return found.zip
  }

  #find(account: string, token: string) {
    this.#forgetOld()
    const upload = this.#uploads.get(token)
    return upload?.account === account ? upload : null
  }

  #forgetOld() {
    const now = this.now()
    for (const [token, { at }] of this.#uploads)
      if (now - at > LIFETIME_MS) this.#uploads.delete(token)
  }
}

const SLIP = '#meus-dados'

const refused = (reason: RestoreRefusal) =>
  destination(`${MY_DATA_PAGE}?restauro-erro=${reason}${SLIP}`)

/** The engine's refusal as the page says it. */
const reasonOf = (outcome: Exclude<Outcome<unknown>, { exitCode: 0 }>) => {
  const { reason } = outcome.output.error
  if (reason === 'not_my_data') return 'nao-e-pacote'
  if (reason === 'unknown_version') return 'versao'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The restore's POST: `acao=previa` with the file `pacote` previews it;
 * `acao=confirmar` with the token `restaurar` restores it. */
export async function restoreAction(
  request: Mutation,
  owner: Owner | null,
  account: string | undefined,
  source: RestoreSource,
  origin: string | undefined,
  pending: PendingRestores,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (account === undefined) return refused('sem-conta')
  const form = request.fields
  const author = { name: poster.name, email: poster.email }
  if (form.get('acao') === 'confirmar') {
    const token = form.get('restaurar')
    const zip = typeof token === 'string' ? pending.take(account, token) : null
    if (zip === null) return refused('expirou')
    const done = await source({ account, zip, dryRun: false, author })
    if (done.exitCode !== 0) return refused(reasonOf(done))
    return destination(`${MY_DATA_PAGE}?restauro=feito${SLIP}`)
  }
  const file = form.get('pacote')
  if (!(file instanceof File) || file.size === 0) return refused('sem-arquivo')
  const zip = new Uint8Array(await file.arrayBuffer())
  const preview = await source({ account, zip, dryRun: true, author })
  if (preview.exitCode !== 0) return refused(reasonOf(preview))
  const token = pending.keep(account, zip, preview.output)
  return destination(`${MY_DATA_PAGE}?restaurar=${token}${SLIP}`)
}

let pending: PendingRestores | undefined
const appPending = () => (pending ??= new PendingRestores())

/** The restore's route for the app. */
export const serveRestore = async (request: Mutation) => {
  const { owner, origin } = await identity(request.http)
  return restoreAction(
    request,
    owner,
    requestAccount(),
    restoreFromEngine(appEngine()),
    origin,
    appPending(),
  )
}

/** The preview under `token`, for the logged-in Conta. */
export const appRestorePreview = (token: string): RestoreReport | null => {
  const account = requestAccount()
  return account === undefined ? null : appPending().preview(account, token)
}
