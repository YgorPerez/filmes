import { expect, it } from 'vite-plus/test'
import { whatFacts } from './report-values'

it('a slow screen says where its time went, and nothing of what nobody knows', () => {
  const said = (parts: object) =>
    whatFacts({
      client: 'tv',
      operation: 'page',
      code: 'slow',
      took: 7000,
      ...parts,
    }).filter(([, value]) => value !== undefined)
  const whole = said({
    redirect: 900,
    answer: 6100,
    queue: 4800,
    server: 1200,
    after: 0,
  })
  expect(whole.slice(2)).toEqual([
    ['Demorou', '7,0 s'],
    ['Redirecionamentos', '0,9 s'],
    ['Resposta', '6,1 s'],
    ['Espera pelo servidor', '4,8 s'],
    ['Só o servidor', '1,2 s'],
    ['Depois da resposta', '0,0 s'],
  ])
  expect(said({}).slice(2)).toEqual([['Demorou', '7,0 s']])
})

it.each([
  ['same_file', 'veio o mesmo arquivo'],
  ['not_better', 'a qualidade encontrada não toma o lugar do filme'],
  ['left_list', 'a fonte saiu da lista'],
  ['no_language', 'as fontes no idioma acabaram'],
  ['nothing_found', 'nenhuma fonte foi encontrada'],
] as const)('a pick with no source says its ending: %s', (ending, text) => {
  const facts = whatFacts({
    client: 'tv',
    operation: 'playback',
    code: 'no_source',
    ending,
  })
  expect(facts).toContainEqual(['Fim da troca', text])
})

it('a play says how it ended, with the status when somebody answered', () => {
  const said = (ended: object) =>
    whatFacts({
      client: 'site',
      operation: 'playback',
      code: 'media_error',
      ended,
    })
  expect(said({ code: 'no_source', status: 404 })).toContainEqual([
    'Como terminou',
    'no_source, HTTP 404',
  ])
  expect(said({ code: 'no_source' })).toContainEqual([
    'Como terminou',
    'no_source',
  ])
})
