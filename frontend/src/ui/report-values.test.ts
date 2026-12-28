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
  const whole = said({ answer: 6100, server: 5200, after: 0 })
  expect(whole.slice(2)).toEqual([
    ['Demorou', '7,0 s'],
    ['Resposta', '6,1 s'],
    ['Só o servidor', '5,2 s'],
    ['Depois da resposta', '0,0 s'],
  ])
  expect(said({}).slice(2)).toEqual([['Demorou', '7,0 s']])
})
