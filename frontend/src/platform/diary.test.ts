// The Diário page (#593) on the real engine fixture: her entries, newest
// first, and the one form route that registers, edits and removes an entry.
import { makeEngine } from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { parseDiaryForm } from '#/content/diary-form'
import {
  diaryAction,
  diaryFromEngine,
  myDiaryPage,
  type Diaries,
} from './diary'
import type { Rater } from './ratings'

const TEO: Rater = { person: 'teo', name: 'Teo', email: 'teo@example.org' }

const ORIGIN = 'http://localhost'

const form = (fields: Record<string, string>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return body
}

const post = (fields: Record<string, string>, origin = ORIGIN) =>
  new Request(`${ORIGIN}/diario/enviar`, {
    method: 'POST',
    body: form(fields),
    headers: { origin },
  })

const withDiaries = async <A>(
  vars: Record<string, string | undefined>,
  task: (diaries: Diaries) => Promise<A>,
) => {
  const engine = makeEngine(vars)
  try {
    return await task(diaryFromEngine(engine))
  } finally {
    await engine.dispose()
  }
}

const location = (response: Response) => response.headers.get('Location')

describe('reading the Diário form', () => {
  it('reads a new entry with every field', () => {
    expect(
      parseDiaryForm(
        form({
          acao: 'registrar',
          filme: 'tt9000101',
          data: '2026-11-18',
          nota: '9/10',
          revisao: 'sim',
          resenha: 'O farol no fim.',
          spoiler: 'sim',
          visibilidade: 'privada',
        }),
      ),
    ).toEqual({
      kind: 'add',
      film: 'tt9000101',
      page: 1,
      fields: {
        watched: '2026-11-18',
        rating: 9,
        rewatched: true,
        writeup: 'O farol no fim.',
        spoiler: true,
        visibility: 'private',
      },
    })
  })

  it('reads "não lembro" as no date, an empty date as today, and no Nota as none', () => {
    const fields = (extra: Record<string, string>) => {
      const read = parseDiaryForm(
        form({ acao: 'editar', id: '2026-11-20-1', pagina: '2', ...extra }),
      )
      if (read?.kind !== 'edit') throw new Error('not an edit')
      return { ...read.fields, page: read.page }
    }
    expect(fields({ data: '2026-11-18', 'nao-lembro': 'sim' })).toEqual({
      watched: null,
      rating: null,
      rewatched: false,
      writeup: null,
      spoiler: false,
      visibility: 'public',
      page: 2,
    })
    expect(fields({ data: '', nota: '' }).watched).toBeUndefined()
  })

  it('reads a removal by its id', () => {
    expect(
      parseDiaryForm(form({ acao: 'apagar', id: '2026-11-20-1' })),
    ).toEqual({ kind: 'remove', id: '2026-11-20-1', page: 1 })
  })

  it('refuses a form it cannot read', () => {
    const refused: Record<string, string>[] = [
      {},
      { acao: 'registrar', filme: 'Q42' },
      { acao: 'registrar', filme: 'tt9000101', data: '18/11/2026' },
      { acao: 'registrar', filme: 'tt9000101', nota: '11/10' },
      { acao: 'registrar', filme: 'tt9000101', nota: '7.5/10' },
      { acao: 'editar', id: '../teo' },
      { acao: 'apagar' },
    ]
    expect(refused.map((fields) => parseDiaryForm(form(fields)))).toEqual(
      refused.map(() => null),
    )
  })
})

describe('the Diário page', () => {
  it('lists her entries, newest first, and null when the engine cannot run', async () => {
    const fixture = useFixture()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const page = await withDiaries(fixture.vars, async (diaries) => {
        await diaryAction(
          post({ acao: 'registrar', filme: 'tt9000101', data: '2026-11-01' }),
          TEO,
          diaries,
          ORIGIN,
        )
        await diaryAction(
          post({ acao: 'registrar', filme: 'tt9000102', data: '2026-11-10' }),
          TEO,
          diaries,
          ORIGIN,
        )
        return myDiaryPage(TEO, diaries, 1)
      })
      // The Diário reads the store, which a missing database leaves alone:
      // an engine that fails stands in for one that cannot run.
      const failing: Diaries = {
        list: async () => ({
          exitCode: 1,
          output: { error: { code: 'internal', message: 'no store' } },
        }),
        write: () => Promise.reject(new Error('not here')),
      }
      const missing = await myDiaryPage(TEO, failing, 1)

      expect(page?.total).toBe(2)
      expect(page?.entries.map((e) => e.title)).toEqual([
        'Maré Baixa',
        'O Farol de Areia',
      ])
      expect(missing).toBeNull()
      expect(log).toHaveBeenCalledWith('engine: internal: no store')
    } finally {
      log.mockRestore()
    }
  })
})

describe('the Diário form route', () => {
  it('registers, edits and removes her entry, and says so', async () => {
    const fixture = useFixture()
    await withDiaries(fixture.vars, async (diaries) => {
      const added = await diaryAction(
        post({
          acao: 'registrar',
          filme: 'tt9000101',
          data: '2026-11-18',
          nota: '9/10',
          resenha: 'O farol no fim.',
        }),
        TEO,
        diaries,
        ORIGIN,
      )
      expect(added.status).toBe(303)
      expect(location(added)).toBe('/diario?feito=registrado')
      const [entry] = (await myDiaryPage(TEO, diaries, 1))?.entries ?? []
      expect(entry).toMatchObject({ rating: 9, writeup: 'O farol no fim.' })
      const id = entry?.id ?? ''

      const edited = await diaryAction(
        post({ acao: 'editar', id, pagina: '2', nota: '', spoiler: 'sim' }),
        TEO,
        diaries,
        ORIGIN,
      )
      expect(location(edited)).toBe('/diario?feito=editado&pagina=2')
      expect((await myDiaryPage(TEO, diaries, 1))?.entries[0]).toMatchObject({
        rating: null,
        writeup: null,
        spoiler: true,
        watched: '2026-11-18',
      })

      const removed = await diaryAction(
        post({ acao: 'apagar', id }),
        TEO,
        diaries,
        ORIGIN,
      )
      expect(location(removed)).toBe('/diario?feito=apagado')
      expect((await myDiaryPage(TEO, diaries, 1))?.total).toBe(0)
    })
  })

  it('goes back to the form with why, keeping the film or the entry', async () => {
    const fixture = useFixture()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await withDiaries(fixture.vars, async (diaries) => {
        const answer = async (fields: Record<string, string>) =>
          location(await diaryAction(post(fields), TEO, diaries, ORIGIN))
        expect(
          await answer({
            acao: 'registrar',
            filme: 'tt9000101',
            data: '2027-01-01',
          }),
        ).toBe('/diario?erro=pedido&filme=tt9000101')
        expect(await answer({ acao: 'registrar', filme: 'tt0000000' })).toBe(
          '/diario?erro=alvo',
        )
        expect(
          await answer({ acao: 'editar', id: '2026-11-20-9', pagina: '3' }),
        ).toBe('/diario?erro=alvo&pagina=3')
        expect(await answer({ acao: 'apagar', id: '2026-11-20-9' })).toBe(
          '/diario?erro=alvo',
        )
        expect(await answer({ acao: 'registrar', filme: 'Q1' })).toBe(
          '/diario?erro=pedido',
        )
      })
      const broken = await withDiaries(
        { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
        (diaries) =>
          diaryAction(
            post({ acao: 'registrar', filme: 'tt9000101' }),
            TEO,
            diaries,
            ORIGIN,
          ),
      )
      expect(location(broken)).toBe('/diario?erro=falha&filme=tt9000101')
    } finally {
      log.mockRestore()
    }
  })

  it('takes only a Dono, from a form of this site', async () => {
    const fixture = useFixture()
    await withDiaries(fixture.vars, async (diaries) => {
      const fields = { acao: 'registrar', filme: 'tt9000101' }
      const none = await diaryAction(post(fields), null, diaries, ORIGIN)
      const other = await diaryAction(
        post(fields, 'https://elsewhere.example'),
        TEO,
        diaries,
        ORIGIN,
      )
      expect(location(none)).toBe('/entrar')
      expect(other.status).toBe(403)
      expect((await myDiaryPage(TEO, diaries, 1))?.total).toBe(0)
    })
  })
})
