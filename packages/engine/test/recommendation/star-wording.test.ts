import { expect, it } from 'vite-plus/test'
import { evidenceInStars } from '@filmes/engine/star-wording'
import {
  neighborhoodText,
  recommend,
  seedText,
  tasteNeighborsText,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

// The Evidência lines the engine writes on 1 to 10, as the screens say them in stars (#2966).

it('says a seed Nota in stars, half by half', () => {
  expect(evidenceInStars(seedText('rating', 4.5, 'Cais (2015)'))).toBe(
    'deu 4,5 estrelas a Cais (2015)',
  )
  expect(evidenceInStars(seedText('rating', 1, 'Cais (2015)'))).toBe(
    'deu 1 estrela a Cais (2015)',
  )
  expect(evidenceInStars(seedText('rating', 0.5, 'Cais (2015)'))).toBe(
    'deu 0,5 estrela a Cais (2015)',
  )
})

it("says the neighbours' mean and the share's cut in stars", () => {
  expect(evidenceInStars(tasteNeighborsText(23, 4.3))).toBe(
    '23 pessoas de gosto parecido deram 4,3 estrelas em média a este título',
  )
  expect(
    evidenceInStars(
      `${seedText('rating', 3, 'Fronteira (2008)')}; ${neighborhoodText(500, 200, true)}`,
    ),
  ).toBe(
    'deu 3 estrelas a Fronteira (2008); das 500 pessoas que deram 4 estrelas ou mais a ele, 40% deram 4 estrelas ou mais a este',
  )
})

it('says the Satisfação line and a shared line in stars', () => {
  expect(
    evidenceInStars(
      'Nas últimas noites, Quim gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o lado de Quim.',
    ),
  ).toBe(
    'Nas últimas noites, Quim gostou menos (deu 1 estrela a Pequenos Milagres). A escolha puxa para o lado de Quim.',
  )
  expect(evidenceInStars('deram 10 de 10 a Corra! (2017)')).toBe(
    'deram 5 estrelas a Corra! (2017)',
  )
})

it('reads a Session stored before the scale of ten as stars already', () => {
  expect(
    evidenceInStars(
      'deu 4,5 a X (1999); das 1.000 pessoas que deram 4 ou mais a ele, 64% fizeram o mesmo com este',
    ),
  ).toBe(
    'deu 4,5 estrelas a X (1999); das 1.000 pessoas que deram 4 estrelas ou mais a ele, 64% fizeram o mesmo com este',
  )
})

it.each([
  'disse que ama 9 de 10 a Zero (2004)',
  'dirigido por Helena Prado, como 3 filmes a que deu nota alta: 8 ou mais (2001)',
  'nota 7,9 no IMDb',
  'disse "deu 8 de 10 a tudo"; dirigido por Helena Prado',
  'deu 4,5 estrelas a 10 de 10 a mais (2015)',
])('leaves alone a line with no Nota of the engine: %s', (text) => {
  expect(evidenceInStars(text)).toBe(text)
})

it('leaves no Nota out of 10 on any line of a Recomendação, whose own text keeps it', async () => {
  const out = await useFixture().ok(
    recommend({ attendees: ['dono', 'iara'], count: 50 }),
  )
  const lines = out.films.flatMap((film) =>
    Object.values(film.evidence).flatMap((own) => own.map((e) => e.text)),
  )
  const outOfTen = / de 10 |deram 8 ou mais/
  expect(lines.filter((text) => outOfTen.test(text)).length).toBeGreaterThan(10)
  expect(
    lines.map(evidenceInStars).filter((text) => outOfTen.test(text)),
  ).toEqual([])
})
