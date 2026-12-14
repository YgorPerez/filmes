import { describe, expect, it } from 'vite-plus/test'
import { badgeForAge, ratingModeFor } from './gallery-search'
import {
  parseAction,
  formProblem,
  nameSearch,
  personSearch,
  problemParam,
  readProblemParam,
  spotOf,
} from './person-action'
import {
  draftOf,
  parseSessionEdit,
  parseRestrictions,
  parseSessionRequest,
  PRESENT_CHILD,
  PRESENT_CHILD_SHOWN,
  presetChildAge,
} from './session-request'
import { isPeopleNotice, isPeopleRefusal } from './people-search'
import { personActionInput } from '#/content/people-inputs'

{
  // A child's age (#1116): the forms' "por causa de" box (on, off, or a
  // pick in Mais opções over it), the page's `nascimento`, and the rating
  // mode starting at her ClassInd.

  const form = (fields: ReadonlyArray<readonly [string, string]>) => {
    const data = new FormData()
    for (const [name, value] of fields) data.append(name, value)
    return data
  }

  const BASIC = [
    ['presentes', 'bruno'],
    ['presentes', 'teo'],
    ['regra', 'padrao'],
  ] as const

  const childAsked = (fields: ReadonlyArray<readonly [string, string]>) => {
    const parsed = parseSessionRequest(form([...BASIC, ...fields]))
    return 'ok' in parsed ? parsed.ok.child : parsed
  }

  describe('the "por causa de" box', () => {
    it('checked asks her age; unchecked turns the Restrição off', () => {
      expect(
        childAsked([
          [PRESENT_CHILD_SHOWN, 'sim'],
          [PRESENT_CHILD, '9'],
        ]),
      ).toBe(9)
      expect(childAsked([[PRESENT_CHILD_SHOWN, 'sim']])).toBe(false)
    })

    it('without the box the form says nothing: the engine decides', () => {
      expect(childAsked([])).toBeUndefined()
    })

    it('an age picked in Mais opções wins over the box', () => {
      expect(
        childAsked([
          [PRESENT_CHILD_SHOWN, 'sim'],
          [PRESENT_CHILD, '9'],
          ['crianca', '12'],
        ]),
      ).toBe(12)
    })

    it('the edit form reads it the same', () => {
      const parsed = parseSessionEdit(
        form([
          ['presentes-campo', 'sim'],
          ['presentes', 'teo'],
          [PRESENT_CHILD_SHOWN, 'sim'],
        ]),
      )
      expect('ok' in parsed && parsed.ok.child).toBe(false)
    })

    it('a form coming back keeps the box, not a pick', () => {
      const shown = [PRESENT_CHILD_SHOWN, 'sim'] as const
      expect(draftOf(form([shown, [PRESENT_CHILD, '9']])).child).toBeUndefined()
      expect(draftOf(form([shown])).child).toBe(false)
      expect(
        draftOf(form([shown, [PRESENT_CHILD, '9'], ['crianca', '12']])).child,
      ).toBe(12)
    })
  })

  describe('a child Programa’s age (#1276)', () => {
    const shown = [PRESENT_CHILD_SHOWN, 'sim'] as const
    it('starts on the box’s age, not the Programa’s L', () => {
      expect(presetChildAge(form([shown, [PRESENT_CHILD, '9']]), 0)).toBe(9)
    })
    it('keeps an age the Dono picked on the chips', () => {
      expect(
        presetChildAge(
          form([shown, [PRESENT_CHILD, '9'], ['crianca', '12']]),
          0,
        ),
      ).toBe(12)
    })
    it('is the Programa’s with no child marked, or the box off', () => {
      expect(presetChildAge(form([]), 0)).toBe(0)
      expect(presetChildAge(form([shown]), 0)).toBe(0)
    })
  })

  describe('nascimento', () => {
    it('reads the year, or `tirar`', () => {
      expect(parseAction({ action: 'nascimento', year: '2016' })).toEqual({
        kind: 'birthYear',
        birthYear: 2016,
      })
      expect(parseAction({ action: 'nascimento', remove: 'sim' })).toEqual({
        kind: 'birthYear',
        birthYear: null,
      })
      expect(parseAction({ action: 'nascimento', year: '16' })).toBeNull()
    })
  })

  describe('the rating mode of a child', () => {
    it('starts at the highest ClassInd at or under her age', () => {
      expect([0, 9, 10, 11, 12, 15, 17].map(badgeForAge)).toEqual([
        'L',
        'L',
        10,
        10,
        12,
        14,
        16,
      ])
      expect(ratingModeFor('teo', 9)).toBe(
        '/galeria/avaliar?classificacao=L&pessoa=teo',
      )
      expect(ratingModeFor('iara')).toBe('/galeria/avaliar?pessoa=iara')
    })
  })

  it('reads validated filter lists like the corresponding session controls', () => {
    const filters = {
      crianca: ['9'],
      'so-tags': ['space', 'time'],
      'sem-ja-visto-campo': ['sim'],
      genero: ['Drama', 'Comedy'],
    }
    const controls = form(
      Object.entries(filters).flatMap(([name, values]) =>
        values.map((value) => [name, value] as const),
      ),
    )
    expect(parseRestrictions(filters)).toEqual(parseRestrictions(controls))
    expect(parseRestrictions(filters)).toMatchObject({
      ok: { child: 9, unseen: false, onlyTags: ['space', 'time'] },
    })
    expect(parseRestrictions({ crianca: ['18'] })).toEqual({
      refused: 'crianca',
    })
  })
}

{
  // The Pessoas list's query: the refusals and the one notice it reads.

  it('knows its refusals and its one notice', () => {
    expect(isPeopleRefusal('pessoa')).toBe(true)
    expect(isPeopleRefusal('baixar')).toBe(true)
    expect(isPeopleRefusal('outra')).toBe(false)
    expect(isPeopleNotice('removida')).toBe(true)
    expect(isPeopleNotice('gravado')).toBe(false)
  })
}

{
  // Where a Pessoa page's post comes back to (#273) and what its query keeps:
  // the ficha that posted, the refused field, the notice and the refusal.

  const form = (fields: Record<string, string>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return personActionInput.read(data)
  }

  describe('spotOf', () => {
    it.each([
      [{ acao: 'declarar' }, 'declarados'],
      [{ acao: 'ajustar', elo: 'director' }, undefined],
      [{ acao: 'remover', tipo: 'seen' }, 'vistos'],
      [{ acao: 'remover', tipo: 'report' }, 'relatos'],
      [{ acao: 'remover' }, 'vetos'],
      [{ acao: 'remover-pessoa' }, 'remover-pessoa'],
      [{ acao: 'favoritos' }, 'favoritos'],
      [{ acao: 'outra' }, undefined],
      [{}, undefined],
    ])('sends %o back to %s', (fields, spot) => {
      expect(spotOf(form(fields))).toBe(spot)
    })
  })

  describe('the refused field in the query', () => {
    it('reads back what it wrote', () => {
      const param = problemParam({ field: 'alvo', problem: 'target' })
      expect(param).toBe('alvo:target')
      expect(readProblemParam(param)).toEqual({
        field: 'alvo',
        problem: 'target',
      })
    })

    it.each([undefined, 3, 'alvo', 'alvo:outro', 'Alvo:target', ':target'])(
      'takes %o for no field',
      (value) => {
        expect(readProblemParam(value)).toBeUndefined()
      },
    )
  })

  describe('personSearch', () => {
    it('keeps what the last form did, where and which field', () => {
      expect(
        personSearch({
          feito: 'gravado',
          erro: 'pedido',
          em: 'declarados',
          campo: 'texto:required',
        }),
      ).toEqual({
        feito: 'gravado',
        erro: 'pedido',
        em: 'declarados',
        campo: 'texto:required',
      })
    })

    it('drops what it does not know', () => {
      expect(
        personSearch({ feito: 'x', erro: 'y', em: 'Vetos!', campo: 'texto:z' }),
      ).toEqual({
        feito: undefined,
        erro: undefined,
        em: undefined,
        campo: undefined,
      })
      expect(personSearch({ em: 7 }).em).toBeUndefined()
    })
  })

  describe('Favoritos (#660)', () => {
    it('reads the new order, with a film added at the end', () => {
      expect(
        parseAction(
          form({
            acao: 'favoritos',
            filmes: 'tt9000103,tt9000101',
            adicionar: 'sim',
            filme: 'tt9000102',
          }),
        ),
      ).toEqual({
        kind: 'favorites',
        films: ['tt9000103', 'tt9000101', 'tt9000102'],
      })
    })

    it('reads an empty list as none', () => {
      expect(parseAction(form({ acao: 'favoritos', filmes: '' }))).toEqual({
        kind: 'favorites',
        films: [],
      })
    })

    it.each<Record<string, string>>([
      { filmes: 'tt1,tt2,tt3,tt4', adicionar: 'sim', filme: 'tt5' },
      { filmes: 'tt1,Q2' },
      { filmes: 'tt1', adicionar: 'sim' },
    ])('refuses %o', (fields) => {
      expect(parseAction(form({ acao: 'favoritos', ...fields }))).toBeNull()
    })

    it('marks the film field when the add form has none', () => {
      expect(
        formProblem(form({ acao: 'favoritos', adicionar: 'sim' })),
      ).toEqual({
        field: 'filme',
        problem: 'required',
      })
    })
  })

  describe('formProblem, field by field', () => {
    it.each<[Record<string, string>, unknown]>([
      [{ acao: 'renomear' }, { field: 'nome', problem: 'required' }],
      [{ acao: 'renomear', nome: 'Iara' }, null],
      [{ acao: 'nascimento' }, { field: 'ano', problem: 'required' }],
      [{ acao: 'nascimento', ano: '2016' }, null],
      [{ acao: 'nascimento', tirar: 'sim' }, null],
      [{ acao: 'favoritos' }, null],
      [
        { acao: 'favoritos', adicionar: 'sim', filme: 'Q1' },
        { field: 'filme', problem: 'film' },
      ],
      [{ acao: 'favoritos', adicionar: 'sim', filme: 'tt1' }, null],
      [{ acao: 'responder' }, { field: 'texto', problem: 'required' }],
      [{ acao: 'dar-acesso' }, { field: 'email', problem: 'required' }],
      [
        { acao: 'editar', tipo: 'seen', nota: '11/10' },
        { field: 'nota', problem: 'rating' },
      ],
      [{ acao: 'editar', tipo: 'seen', nota: '8/10' }, null],
      [{ acao: 'editar', tipo: 'seen' }, null],
      [
        { acao: 'declarar', filme_busca: 'cais' },
        { field: 'filme', problem: 'unpicked' },
      ],
      [
        { acao: 'vetar', alvo_busca: 'terror' },
        { field: 'alvo', problem: 'unpicked' },
      ],
      [{ acao: 'outra' }, null],
    ])('%o: %o', (fields, problem) => {
      expect(formProblem(form(fields))).toEqual(problem)
    })
  })

  describe('nameSearch', () => {
    it('keeps what the Guia’s name form did, and nothing else', () => {
      expect(nameSearch({ em: 'vetos', feito: 'gravado' })).toEqual({})
      expect(nameSearch({ em: 'nome', feito: 'gravado', erro: 'x' })).toEqual({
        em: 'nome',
        feito: 'gravado',
        erro: undefined,
        campo: undefined,
      })
    })

    it('keeps an item’s fato_id and drops anything else', () => {
      const search = personSearch({ editar: 'vetos:3f2a', item: 'a b' })
      expect(search.editar).toBe('vetos:3f2a')
      expect(search.item).toBeUndefined()
    })
  })
}
