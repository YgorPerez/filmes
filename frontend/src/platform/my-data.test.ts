import {
  makeEngine,
  type ErrorCode,
  type MyData,
  type Outcome,
} from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import { myDataDownload, myDataFromEngine, type MyDataSource } from './my-data'
import type { Owner } from './owners'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const ZIP: MyData = {
  fileName: 'filmes-meus-dados-2026-11-20.zip',
  content: new Uint8Array([0x50, 0x4b, 5, 6]),
  documents: 1,
}

const source = (outcome: Outcome<MyData>) => {
  const asked: string[] = []
  const fake: MyDataSource = async (account) => {
    asked.push(account)
    return outcome
  }
  return { fake, asked }
}

const failure = (code: ErrorCode): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code, message: `mensagem de ${code}` } },
})

describe('myDataDownload', () => {
  it('streams her Conta’s ZIP as an attachment, kept by no cache', async () => {
    const { fake, asked } = source({ exitCode: 0, output: ZIP })

    const response = await myDataDownload(BRUNO, 'conta-b', fake)

    expect(asked).toEqual(['conta-b'])
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="filmes-meus-dados-2026-11-20.zip"',
    )
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(ZIP.content)
  })

  it('sends who is not logged in to log in', async () => {
    const { fake, asked } = source({ exitCode: 0, output: ZIP })

    const response = await myDataDownload(null, undefined, fake)

    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/entrar')
    expect(asked).toEqual([])
  })

  it('goes back to Meu gosto with the reason without a Conta or when the engine fails', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const none = source({ exitCode: 0, output: ZIP })
    const broken = source(failure('internal'))

    for (const response of [
      await myDataDownload(BRUNO, undefined, none.fake),
      await myDataDownload(BRUNO, 'conta-b', broken.fake),
    ]) {
      expect(response.status).toBe(303)
      expect(response.headers.get('Location')).toBe(
        '/meu-gosto/dados?erro=meus-dados',
      )
    }
    expect(none.asked).toEqual([])
    expect(errors).toHaveBeenCalled()
    errors.mockRestore()
  })
})

describe('myDataFromEngine', () => {
  // The ZIP itself is the engine's test (`test/export/my-data.test.ts`)
  // and the e2e's (`e2e/export.e2e.ts`).
  it('passes on the error of an engine that cannot start', async () => {
    const engine = makeEngine({})
    try {
      expect(await myDataFromEngine(engine)('conta-b')).toMatchObject({
        exitCode: 1,
        output: { error: { code: 'missing_config' } },
      })
    } finally {
      await engine.dispose()
    }
  })
})
