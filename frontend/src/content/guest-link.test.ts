// A guest on the Link da Sessão: what her name's refusal and her import's
// outcome read from the address, and where the import posts.
import { describe, expect, it } from 'vite-plus/test'
import {
  guestImportPostPath,
  guestJoinSearch,
  guestImportSearch,
} from './guest-link'

const LINK = { sessao: 's', chave: 'k', presente: 'quim' }

describe('the guest on the Link da Sessão', () => {
  it('reads why her name was refused, the Dono’s quota included (#527)', () => {
    expect(guestJoinSearch({ ...LINK, entrada: 'limite' }).entrada).toBe(
      'limite',
    )
    expect(guestJoinSearch({ ...LINK, entrada: 'outra' }).entrada).toBe(
      undefined,
    )
  })

  it('reads an import refusal the link can give, and none it never gives', () => {
    expect(guestImportSearch({ ...LINK, erro: 'arquivo' }).erro).toBe('arquivo')
    expect(guestImportSearch({ ...LINK, erro: 'trakt-sem' }).erro).toBe(
      undefined,
    )
    expect(guestImportSearch({ ...LINK, erro: 'limite-imports' }).erro).toBe(
      undefined,
    )
    expect(guestImportSearch({ ...LINK, erro: 'nada' }).erro).toBe(undefined)
  })

  it('reads what the import did and its counts, only whole and not negative', () => {
    expect(
      guestImportSearch({ ...LINK, feito: 'novo', notas: '12', vistos: '0' }),
    ).toMatchObject({ ...LINK, feito: 'novo', notas: 12, vistos: 0 })
    expect(
      guestImportSearch({ ...LINK, feito: 'x', notas: '-1', vistos: '1.5' }),
    ).toMatchObject({ feito: undefined, notas: undefined, vistos: undefined })
  })

  it('keeps her first step when the router validates its own output again (#1490)', () => {
    const once = guestImportSearch({ ...LINK, inicio: 1 })
    expect(once.inicio).toBe(true)
    // The router writes `inicio: true` back to the address, and reads it
    // back as `true` (or `'true'`): Pular must stay.
    expect(guestImportSearch(once).inicio).toBe(true)
    expect(guestImportSearch({ ...LINK, inicio: 'true' }).inicio).toBe(true)
    expect(guestImportSearch({ ...LINK, inicio: '0' }).inicio).toBe(undefined)
  })

  it('posts the import with the link in the address', () => {
    expect(guestImportPostPath('s', 'k', 'quim')).toBe(
      '/participar/importar/enviar?sessao=s&chave=k&presente=quim',
    )
  })
})
