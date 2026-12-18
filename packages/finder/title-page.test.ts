import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { breakdownLines } from './title-page.ts'

await test('Como chegamos nisso: her Nota prevista from her taste neighbours, in her words', () => {
  const lines = breakdownLines(
    {
      neighbors: 20,
      raters: 2,
      prediction: {
        spread: { min: 7, median: 7.5, max: 8 },
        sharedFilms: 41.6,
        raw: 8.2,
        value: 7.5,
        calibration: { films: 30, shift: -0.7 },
        confidence: {
          value: 0.42,
          deviation: 0.5,
          residual: 0,
          margin: 1,
          safe: 6.9,
        },
      },
    },
    'Você',
  )
  assert.deepEqual(lines, [
    '2 de 20 pessoas de gosto parecido deram nota a este filme.',
    'Na sua escala, dariam de 7,0 a 8,0; no meio, 7,5.',
    'Cada uma tem por volta de 42 filmes em comum com você.',
    'Com só duas pessoas, a confiança fica baixa: elas não dizem quanto as outras discordariam.',
    'Antes da Calibração: 8,2 · depois: 7,5',
    'Seus vizinhos dão notas mais altas que você: descontamos 0,7.',
    'Confiança: 42%. É a chance de a sua nota ficar a até 1 ponto desta: sobe com mais vizinhos e quando eles concordam (as notas deles variam 0,5 para cima ou para baixo).',
    'Nota segura: 6,9, a prevista descontada a dúvida. É a ordem pela Nota prevista no Explorar.',
  ])
})

await test('Como chegamos nisso: no neighbour explains it', () => {
  assert.deepEqual(
    breakdownLines({ neighbors: 0, raters: 0, prediction: null }, 'Iara'),
    ['Hoje não há vizinhos de gosto que bastem para explicar esta nota.'],
  )
})
