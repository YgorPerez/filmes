// Meu gosto's search params of "Restaurar de um pacote" (#642): only a
// token, "feito" and a known refusal come through.
import { describe, expect, it } from 'vite-plus/test'
import { restoreSearch } from './my-data-restore'

const TOKEN = '6f1c2d3e-4a5b-4c6d-8e7f-901234567890'

describe('restoreSearch', () => {
  it('keeps a preview token, the done mark and a known refusal', () => {
    expect(
      restoreSearch({
        restaurar: TOKEN,
        restauro: 'feito',
        'restauro-erro': 'expirou',
      }),
    ).toEqual({
      restaurar: TOKEN,
      restauro: 'feito',
      'restauro-erro': 'expirou',
    })
  })

  it('drops what a link could make up', () => {
    expect(
      restoreSearch({
        restaurar: '../../etc',
        restauro: 'sim',
        'restauro-erro': 'outro',
      }),
    ).toEqual({
      restaurar: undefined,
      restauro: undefined,
      'restauro-erro': undefined,
    })
    expect(restoreSearch({ restaurar: 42 })).toEqual({
      restaurar: undefined,
      restauro: undefined,
      'restauro-erro': undefined,
    })
  })
})
