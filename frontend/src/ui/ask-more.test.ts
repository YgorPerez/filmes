import { describe, expect, it } from 'vite-plus/test'
import { askMore } from './request-summary'
import { UNSEEN_SHOWN } from '#/content/session-request'

const CONTEXT = { services: [], similar: [] }

const form = (fields: readonly (readonly [string, string])[]) => {
  const data = new FormData()
  data.append(UNSEEN_SHOWN, 'sim')
  data.append('sem-ja-visto', 'sim')
  for (const [name, value] of fields) data.append(name, value)
  return data
}

describe('Mais ajustes of Pedir filme (#2956)', () => {
  it('counts nothing on a new form, though its default is said', () => {
    const more = askMore(form([]), CONTEXT)
    expect(more.set).toBe(0)
    expect(more.lines.limites).toBe('ninguém viu')
    expect(more.lines.grupo).toBeNull()
  })

  it('counts each choice under it, the shortest time too, and none of the screen’s', () => {
    const more = askMore(
      form([
        ['climas', 'leve'],
        ['duracao', '120'],
        ['duracao-min', '80'],
        ['sem-lento', 'sim'],
        ['quantos', '3'],
      ]),
      CONTEXT,
    )
    expect(more.set).toBe(3)
    expect(more.lines.limites).toBe(
      'ninguém viu · nada lento · pelo menos 1h20',
    )
    expect(more.lines.grupo).toBe('lista de 3')
  })
  it('counts no list of the size every list has (#2980)', () => {
    const more = askMore(form([['quantos', '5']]), CONTEXT)
    expect(more.set).toBe(0)
    expect(more.lines.grupo).toBeNull()
  })
})
