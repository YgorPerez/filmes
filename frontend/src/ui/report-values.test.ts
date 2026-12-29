import { expect, it } from 'vite-plus/test'
import { whatFacts, whereFacts } from './report-values'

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
    serverWait: 4800,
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

it('a pause says its first stop, and a slow picture its frames', () => {
  const said = (code: 'media_paused' | 'low_fps', parts: object) =>
    whatFacts({ client: 'tv', operation: 'playback', code, ...parts })
      .filter(([, value]) => value !== undefined)
      .slice(2)
  const stutter = {
    first: 2500,
    after: 'start',
    heldStart: 1000,
    heldStop: 0,
    pace: 0,
  }
  expect(said('media_paused', { stutter })).toEqual([
    ['Primeira parada', '2,5 s depois de começar'],
    ['Parou depois de', 'o começo do filme'],
    ['Filme guardado ao começar', '1,0 s'],
    ['Filme guardado ao parar', '0,0 s'],
    ['Chegada do filme', '0% da velocidade dele'],
  ])
  const fps = { frames: 90, late: 2, launch: 9100, open: 3100, refresh: 60 }
  expect(said('low_fps', { fps })).toEqual([
    ['Quadros medidos', 90],
    ['Quadros atrasados', 2],
    ['Desde que abriu o Finder', '9,1 s'],
    ['Desde que abriu a tela', '3,1 s'],
    ['Taxa da tela', '60 Hz'],
  ])
})

it('a report from a device under test says so', () => {
  const report = { client: 'tv', operation: 'page', code: 'slow' } as const
  const name = 'Aparelho em teste'
  expect(whereFacts({ ...report, device: { test: true } })).toContainEqual([
    name,
    'sim',
  ])
  expect(whereFacts(report)).toContainEqual([name, undefined])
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
  const said = (playEnd: object) =>
    whatFacts({
      client: 'site',
      operation: 'playback',
      code: 'media_error',
      playEnd,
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
