import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vite-plus/test'
import { BillboardExample } from './billboard-example'
import { EXAMPLE } from './billboard-example.copy'

const html = renderToStaticMarkup(<BillboardExample />)

/** The page's text, without its tags. */
const text = html.replace(/<[^>]+>/gu, '').replaceAll('&amp;', '&')

describe('the example Cartaz', () => {
  it('lists the films in order, each with its facts', () => {
    const titles = [...html.matchAll(/<h3[^>]*>.*?<\/h3>/gu)].map((match) =>
      match[0].replace(/<[^>]+>/gu, '').replaceAll('&amp;', '&'),
    )
    expect(titles).toEqual(['1Sal & Ferrugem', '2Jardim Suspenso', '3Cais 2'])
    expect(text).toContain('2019 · 1h52 · Aventura · Comédia')
  })

  it('says why each Presente would like a film, with the Força and the Fonte', () => {
    expect(text).toContain(
      'Iara: deu 10 de 10 a As Horas Lentas (2021), também de Helena Prado',
    )
    expect(text).toContain('Fonte: Letterboxd da Iara')
    expect(html).toContain('aria-label="Força forte"')
    expect(html).toContain('aria-label="Força moderada"')
    // The film a line names is set apart from the scores around it.
    expect(html).toContain('<cite class="italic">As Horas Lentas</cite>')
    expect(text).toContain('previsto · Iara 8,6 · Teo 8,1')
  })

  it('says so when it knows nothing of a Presente about a film', () => {
    expect(text).toContain(EXAMPLE.withoutFact('Iara'))
  })

  it('shows each Voto and the film they led to', () => {
    for (const film of EXAMPLE.films)
      for (const vote of film.votes)
        expect(text).toContain(EXAMPLE.voteLabel(vote))
    expect(text).toContain('Iara: sim, em 1º lugar')
    expect(text).toContain(`${EXAMPLE.tonight.label}Sal & Ferrugem`)
    expect(text).toContain(EXAMPLE.dropped)
  })

  it('is read-only and says the night is made up', () => {
    expect(html).not.toMatch(/<(?:form|button|input|textarea|select)\b/u)
    expect(html).not.toContain('<img')
    expect(text).toContain('Esta noite é inventada')
  })

  it('leads a visitor to the sign-in and back to Entrar', () => {
    expect(html).toMatch(
      /<a href="\/auth\/google"[^>]*>Entrar com Google<\/a>/u,
    )
    expect(html).toContain('<a href="/entrar"')
  })

  it('leads a Dono who opened it to Hoje, never to the sign-in', () => {
    const signedIn = renderToStaticMarkup(<BillboardExample signedIn />)
    expect(signedIn).not.toContain('/auth/google')
    expect(signedIn).not.toContain('href="/entrar"')
    expect(signedIn).toMatch(/<a href="\/"[^>]*>Ir para Hoje<\/a>/u)
  })
})
