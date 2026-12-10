// @vitest-environment happy-dom
// A film's title inside an Evidência line is set apart from the scores
// around it (#1088): "deu 8,5 de 10 a 50% (2011)" read "50%" as a score.
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EvidenceText } from './evidence-line'

afterEach(cleanup)

const titles = (text: string) =>
  [
    ...render(<EvidenceText text={text} />).container.querySelectorAll('cite'),
  ].map((cite) => cite.textContent)

describe('EvidenceText', () => {
  it('sets each film title apart, without its year', () => {
    expect(
      titles('deu 8,5 de 10 a 50% (2011), também com Anjelica Huston'),
    ).toEqual(['50%'])
    expect(
      titles(
        'deu 6 de 10 a O Farol de Areia (2012); das 50 pessoas que deram 8 ou mais a ele, 30% deram 8 ou mais a este',
      ),
    ).toEqual(['O Farol de Areia'])
    expect(
      titles('disse que ama Fronteira, Parte 1 (2008), também com Davi Couto'),
    ).toEqual(['Fronteira, Parte 1'])
    expect(
      titles(
        'dirigido por Helena Prado, como 3 filmes a que deu nota alta: O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018)',
      ),
    ).toEqual(['O Farol de Areia', 'Maré Baixa', 'Cidade de Vidro'])
  })

  it('sets the first of a long list apart too (#1348)', () => {
    expect(
      titles(
        'do gênero drama, como 12 filmes a que deu nota alta, entre eles Fronteira (2008), Maré Baixa (2015) e Cais (2010)',
      ),
    ).toEqual(['Fronteira', 'Maré Baixa', 'Cais'])
  })

  it('keeps the whole text, and a line with no film as it is', () => {
    const { container } = render(
      <EvidenceText text="deu 8,5 de 10 a 50% (2011), também com Anjelica Huston" />,
    )
    expect(container.textContent).toBe(
      'deu 8,5 de 10 a 50% (2011), também com Anjelica Huston',
    )
    expect(
      titles(
        '3 pessoas de gosto parecido deram 9,6 de 10 em média a este filme',
      ),
    ).toEqual([])
  })
})
