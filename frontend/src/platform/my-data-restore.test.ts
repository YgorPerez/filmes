import type {
  ErrorCode,
  ErrorReason,
  Outcome,
  RestoreReport,
} from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  PendingRestores,
  restoreAction,
  type RestoreSource,
} from './my-data-restore'
import type { Owner } from './owners'

const ORIGIN = 'http://localhost:3000'

const BETO: Owner = {
  person: 'beto',
  name: 'Beto',
  email: 'beto@example.org',
  admin: false,
}

const COUNTS = {
  vetoes: 1,
  adjustments: 0,
  stated: 0,
  seen: 12,
  groupPicks: 0,
  watchlist: 0,
  imports: 1,
  programs: 0,
}

const report = (dryRun: boolean): RestoreReport => ({
  person: 'beto',
  from: 'ana',
  sameAccount: false,
  dryRun,
  added: COUNTS,
  kept: { ...COUNTS, seen: 0, vetoes: 0, imports: 0 },
  ignored: { sessions: 2, people: 0, social: 1 },
})

const PACKAGE = new Uint8Array([0x50, 0x4b, 3, 4, 7])

/** The engine's restore as a fake: what it was asked, and its answer. */
const source = (answer: (dryRun: boolean) => Outcome<RestoreReport>) => {
  const asked: Array<{ account: string; zip: number[]; dryRun: boolean }> = []
  const fake: RestoreSource = async ({ account, zip, dryRun }) => {
    asked.push({ account, zip: [...zip], dryRun })
    return answer(dryRun)
  }
  return { fake, asked }
}

const success = (dryRun: boolean): Outcome<RestoreReport> => ({
  exitCode: 0,
  output: report(dryRun),
})

const refusal = (code: ErrorCode, reason?: ErrorReason) => () =>
  ({
    exitCode: code === 'invalid_usage' ? 2 : 1,
    output: {
      error: {
        code,
        message: `mensagem de ${code}`,
        ...(reason && { reason }),
      },
    },
  }) as Outcome<RestoreReport>

const post = (fields: Record<string, string | Blob>, origin = ORIGIN) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return new Request(`${ORIGIN}/meus-dados/restaurar`, {
    method: 'POST',
    headers: { origin },
    body: form,
  })
}

const upload = () =>
  post({
    acao: 'previa',
    pacote: new File([PACKAGE], 'filmes-meus-dados.zip'),
  })

const locationOf = (response: Response) =>
  new URL(response.headers.get('Location') ?? '', ORIGIN)

describe('restoreAction', () => {
  it('a package uploaded is previewed, kept for her Conta, and confirmed', async () => {
    const pending = new PendingRestores()
    const { fake, asked } = source(success)

    const previewed = await restoreAction(
      upload(),
      BETO,
      'conta-b',
      fake,
      ORIGIN,
      pending,
    )

    expect(previewed.status).toBe(303)
    const at = locationOf(previewed)
    expect(at.pathname).toBe('/meu-gosto')
    expect(at.hash).toBe('#meus-dados')
    const token = at.searchParams.get('restaurar') ?? ''
    expect(pending.preview('conta-b', token)).toEqual(report(true))
    expect(pending.preview('conta-c', token)).toBeNull()

    const done = await restoreAction(
      post({ acao: 'confirmar', restaurar: token }),
      BETO,
      'conta-b',
      fake,
      ORIGIN,
      pending,
    )

    expect(locationOf(done).search).toBe('?restauro=feito')
    expect(asked).toEqual([
      { account: 'conta-b', zip: [...PACKAGE], dryRun: true },
      { account: 'conta-b', zip: [...PACKAGE], dryRun: false },
    ])
    expect(pending.preview('conta-b', token)).toBeNull()
  })

  it('a confirm with a token of another Conta, or one forgotten, restores nothing', async () => {
    const pending = new PendingRestores()
    const { fake, asked } = source(success)
    const token = locationOf(
      await restoreAction(upload(), BETO, 'conta-b', fake, ORIGIN, pending),
    ).searchParams.get('restaurar')!

    for (const [account, sent] of [
      ['conta-c', token],
      ['conta-b', 'outro'],
    ] as const) {
      const response = await restoreAction(
        post({ acao: 'confirmar', restaurar: sent }),
        BETO,
        account,
        fake,
        ORIGIN,
        pending,
      )
      expect(locationOf(response).search).toBe('?restauro-erro=expirou')
    }
    expect(asked.filter((a) => !a.dryRun)).toEqual([])
  })

  it('says why: no file, no package, an unknown version, no Conta', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const cases = [
      [post({ acao: 'previa' }), 'conta-b', success, 'sem-arquivo'],
      [
        upload(),
        'conta-b',
        refusal('invalid_usage', 'not_my_data'),
        'nao-e-pacote',
      ],
      [
        upload(),
        'conta-b',
        refusal('invalid_usage', 'unknown_version'),
        'versao',
      ],
      [upload(), undefined, success, 'sem-conta'],
      [upload(), 'conta-b', refusal('internal'), 'falha'],
    ] as const
    for (const [request, account, answer, reason] of cases) {
      const response = await restoreAction(
        request,
        BETO,
        account,
        source(answer).fake,
        ORIGIN,
        new PendingRestores(),
      )
      expect(locationOf(response).search).toBe(`?restauro-erro=${reason}`)
    }
    errors.mockRestore()
  })

  it('sends who is not logged in to log in, and refuses another site', async () => {
    const { fake, asked } = source(success)
    const pending = new PendingRestores()

    const anonymous = await restoreAction(
      upload(),
      null,
      undefined,
      fake,
      ORIGIN,
      pending,
    )
    const foreign = await restoreAction(
      post({ acao: 'previa' }, 'https://outro.example'),
      BETO,
      'conta-b',
      fake,
      ORIGIN,
      pending,
    )

    expect(locationOf(anonymous).pathname).toBe('/entrar')
    expect(foreign.status).toBe(403)
    expect(asked).toEqual([])
  })
})

describe('PendingRestores', () => {
  it('forgets an upload after half an hour, and keeps only the latest few', () => {
    let now = 0
    const pending = new PendingRestores(() => now, 2)
    const first = pending.keep('conta-b', PACKAGE, report(true))
    now = 31 * 60 * 1000
    expect(pending.preview('conta-b', first)).toBeNull()

    const tokens = ['a', 'b', 'c'].map((account) =>
      pending.keep(account, PACKAGE, report(true)),
    )
    expect(pending.preview('a', tokens[0]!)).toBeNull()
    expect(pending.preview('c', tokens[2]!)).toEqual(report(true))
  })
})
