import { UNSEEN_SHOWN } from '@filmes/finder/ask-fields'
import { describe, expect, it } from 'vite-plus/test'
import { askRowLines } from './request-summary'

const form = (fields: readonly (readonly [string, string])[]) => {
  const data = new FormData()
  data.append(UNSEEN_SHOWN, 'sim')
  data.append('sem-ja-visto', 'sim')
  for (const [name, value] of fields) data.append(name, value)
  return data
}

describe('the rows of O que assistir? (#2956, #3191)', () => {
  it('says only the default of a new form', () => {
    expect(askRowLines(form([]), {})).toEqual({
      limites: 'ninguém viu',
      origem: null,
      tags: null,
      ajuste: null,
      frase: null,
    })
  })

  it('says each choice on its row, and none of the screen’s', () => {
    const lines = askRowLines(
      form([
        ['climas', 'leve'],
        ['duracao', '120'],
        ['duracao-min', '80'],
        ['sem-lento', 'sim'],
        ['decada', '1990'],
        ['ate', '1999'],
        ['premio', 'Q102427'],
        ['sem-tags', 'heist'],
        ['quantos', '3'],
        ['pedido', 'algo leve'],
      ]),
      {
        label: (_, value) => (value === 'heist' ? 'assalto' : 'Oscar'),
        panel: ['Desconhecido'],
        tags: ['praia'],
        preset: 'Noite de terror',
      },
    )
    expect(lines).toEqual({
      limites: 'ninguém viu · nada lento · pelo menos 1h20',
      origem: 'anos 90 · até 1999 · Oscar',
      tags: 'praia · sem assalto',
      ajuste: 'Desconhecido · lista de 3',
      frase: '“algo leve” · Noite de terror',
    })
  })

  it('says no list of the size every list has (#2980)', () => {
    expect(askRowLines(form([['quantos', '5']]), {}).ajuste).toBeNull()
  })
})
