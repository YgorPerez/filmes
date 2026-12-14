import { describe, expect, it } from 'vite-plus/test'
import {
  localize,
  parseReport,
  tidyReport,
  weightsToml,
  OPERATIONS,
} from './evaluation-report'
import { readFileSync } from 'node:fs'

{
  // The report as the page reads it: its sections and blocks, the long
  // prose in pt-BR, the YAML as the engine wrote it, and the weights back
  // as TOML.

  const REPORT = `# Avaliação de 2026-11-20

## Offline

| Amostra | Pessoas | Recall@50 |
| --- | ---: | :---: |
| Pessoas | 4 | 80.0% (4/5) |

Parecença média no top 5: Pessoas 0.27708333333333335.
O corte retém os 20% mais recentes.

## Online

- Sessões com Feedback na janela: 0
- Reação média: 0.6666666666666666
- Medida que decide: offline

## Pesos

\`\`\`yaml
path:
  weight:
    cast: 0.375
utility:
  decay: 0.8
\`\`\`
`

  describe('parseReport', () => {
    it('splits the ## sections into tables, paragraphs, lists and code', () => {
      expect(parseReport(REPORT)).toEqual([
        {
          title: 'Offline',
          blocks: [
            {
              kind: 'table',
              head: ['Amostra', 'Pessoas', 'Recall@50'],
              align: ['left', 'right', 'center'],
              rows: [['Pessoas', '4', '80% (4/5)']],
            },
            {
              kind: 'paragraph',
              text: 'Parecença média no top 5: Pessoas 0,28. O corte retém os 20% mais recentes.',
            },
          ],
        },
        {
          title: 'Online',
          blocks: [
            {
              kind: 'list',
              items: [
                'Sessões com Feedback na janela: 0',
                'Reação média: 0,67',
                'Medida que decide: o teste com Notas reservadas',
              ],
            },
          ],
        },
        {
          title: 'Pesos',
          blocks: [
            {
              kind: 'code',
              text: 'path:\n  weight:\n    cast: 0.375\nutility:\n  decay: 0.8',
            },
          ],
        },
      ])
    })
  })

  describe('localize', () => {
    it('writes decimals in pt-BR, never a hash, a version or a file', () => {
      expect(localize('0.375 e 0.5 e 2.25 e 80.0%, fim 0.28.')).toBe(
        '0,38 e 0,5 e 2,25 e 80%, fim 0,28.',
      )
      expect(localize('ab12.3456cd 1.2.3456 v1.0 ml-32m/ratings.csv')).toBe(
        'ab12.3456cd 1.2.3456 v1.0 ml-32m/ratings.csv',
      )
    })

    it('says the measure that decides in words', () => {
      expect(localize('Medida que decide: online')).toBe(
        'Medida que decide: o Feedback das Sessões',
      )
    })
  })

  describe('weightsToml', () => {
    it('gives the weights back as config/weights.toml writes them', () => {
      expect(
        weightsToml(
          "path:\n  weight:\n    cast: 0.5\n    genre: 0.3\nutility:\n  decay: 0.8\nmood:\n  name: 'leve'",
        ),
      ).toBe(
        '[path.weight]\ncast = 0.5\ngenre = 0.3\n\n[utility]\ndecay = 0.8\n\n[mood]\nname = "leve"',
      )
    })

    it('reads no list', () => {
      expect(weightsToml('moods:\n  - leve')).toBeNull()
    })
  })

  describe('tidyReport', () => {
    it('gives MovieLens its missing dump in its row, and drops the warning', () => {
      const sections = parseReport(
        [
          '## Offline',
          '| Amostra | Pessoas | Recall@50 |',
          '| --- | ---: | ---: |',
          '| Pessoas | 4 | 80.0% (4/5) |',
          '| MovieLens | 0 | — (0/0) |',
          '## Avisos',
          '- A amostra offline do MovieLens exige ml-32m/ratings.csv no Catálogo.',
        ].join('\n'),
      )
      expect(tidyReport(sections, {})).toEqual([
        {
          title: 'Offline',
          blocks: [
            {
              kind: 'table',
              head: ['Amostra', 'Pessoas', 'Recall@50'],
              align: ['left', 'right', 'right'],
              rows: [
                ['Pessoas', '4', '80% (4/5)'],
                ['MovieLens', 'sem dados: falta o ml-32m no Catálogo'],
              ],
            },
          ],
        },
      ])
    })

    it('calls the grid’s sets of weights combinações, as the page does', () => {
      const sections = parseReport(
        [
          '## Grade de pesos',
          '',
          'Foram testados 411 conjuntos. A ordem usa a média do Recall@50.',
        ].join('\n'),
      )
      expect(tidyReport(sections, {})).toEqual([
        {
          title: 'Grade de pesos',
          blocks: [
            {
              kind: 'paragraph',
              text: 'Foram testadas 411 combinações. A ordem usa a média do Recall@50.',
            },
          ],
        },
      ])
    })
  })
}

{
  // The words Operações builds from the evaluation and the console: the
  // verdict, the change since the report before, the Feedback of the Sessões,
  // the weights a better combination changes, the rows a query returned.

  const COPY = OPERATIONS.evaluation

  describe('the Operações copy', () => {
    it('says how much of the queue it lists', () => {
      expect(OPERATIONS.push.pendingList(12, 5)).toBe(
        '12 commits na fila. Os 5 mais recentes:',
      )
      expect(OPERATIONS.push.pendingList(3, 3)).toBe('3 commits na fila:')
    })

    it('says who started which run and how long it takes', () => {
      expect(COPY.startedBy('Bruno', '2026-11-20T12:00:00Z', true)).toMatch(
        /^Bruno iniciou a comparação de pesos em .*alguns minutos\.$/u,
      )
      expect(COPY.startedBy('Bruno', '2026-11-20T12:00:00Z', false)).toMatch(
        /^Bruno iniciou a avaliação em .*cerca de 1 minuto\.$/u,
      )
    })

    it('writes the verdict with or without a measure, for one or many', () => {
      expect(COPY.verdict(null, 1)).toBe(
        'Sem medida: nenhuma Nota alta reservada entre 1 Pessoa.',
      )
      expect(COPY.verdict(null, 3)).toBe(
        'Sem medida: nenhuma Nota alta reservada entre 3 Pessoas.',
      )
      expect(COPY.verdict(0.5, 1)).toBe(
        'A lista acerta 50% das Notas altas reservadas, com 1 Pessoa.',
      )
    })

    it('says the change since the report before, up, down or none', () => {
      expect(COPY.delta(0.4, 0.4, '2026-11-13')).toBe('Igual à de 13 nov 2026.')
      expect(COPY.delta(0.39, 0.4, '2026-11-13')).toBe(
        '−1 ponto desde 13 nov 2026.',
      )
      expect(COPY.delta(0.3, 0.4, '2026-11-13')).toBe(
        '−10 pontos desde 13 nov 2026.',
      )
    })

    it('tells the Feedback of the Sessões and which test weighs more', () => {
      expect(COPY.online(0, null)).toBe('Nenhuma Sessão com Feedback.')
      expect(COPY.online(1, null)).toBe(
        'Feedback de 1 Sessão. Sem taxa de escolha no top 5.',
      )
      expect(COPY.online(4, 0.25)).toBe(
        'Feedback de 4 Sessões. O filme escolhido estava no top 5 em 25% delas.',
      )
      expect(COPY.priority('online')).toMatch(/^Já há Sessões suficientes/u)
      expect(COPY.priority('offline')).toMatch(/^Ainda há poucas Sessões/u)
    })
  })

  /** The keys of `[path.weight]` in `config/weights.toml`, which the grid
   * varies every one of. */
  const pathWeightKeys = () => {
    const toml = readFileSync(
      new URL('../../../config/weights.toml', import.meta.url),
      'utf8',
    )
    const section = toml.split(/^\[path\.weight\]$/mu)[1]?.split(/^\[/mu)[0]
    return [...(section ?? '').matchAll(/^(\w+)\s*=/gmu)].map((m) => m[1]!)
  }

  describe('the Operações copy, weights and rows', () => {
    it('names every weight of the content path the grid can change', () => {
      const keys = pathWeightKeys()
      expect(keys).toContain('cinematography')
      expect(keys).toContain('producer')
      for (const key of keys)
        expect(
          COPY.change({ section: 'path.weight', key, from: 1, to: 0.75 }),
        ).not.toMatch(/^path\.weight\./u)
      expect(
        COPY.change({
          section: 'path.weight',
          key: 'cinematography',
          from: 0.5,
          to: 0.375,
        }),
      ).toBe('fotografia 0,5 → 0,375')
    })

    it('names a weight it knows and writes the key of one it does not', () => {
      expect(
        COPY.change({
          section: 'path.weight',
          key: 'cast',
          from: 0.5,
          to: 0.625,
        }),
      ).toBe('elenco 0,5 → 0,625')
      expect(
        COPY.change({ section: 'bet', key: 'floor', from: null, to: 2 }),
      ).toBe('bet.floor — → 2')
      expect(
        COPY.toml([
          { section: 'bet', key: 'floor', from: null, to: 2 },
          { section: 'path.weight', key: 'cast', from: 0.5, to: 0.625 },
          { section: 'bet', key: 'ceiling', from: 1, to: 3 },
        ]),
      ).toBe('[bet]\nfloor = 2\nceiling = 3\n\n[path.weight]\ncast = 0.625')
    })

    it('counts the rows a query returned', () => {
      expect(OPERATIONS.consult.rows(5000, 1000)).toBe(
        'Mostrando as primeiras 1.000 de 5.000 linhas. Use LIMIT e OFFSET para ver o resto.',
      )
      expect(OPERATIONS.consult.rows(1, 1)).toBe('1 linha.')
      expect(OPERATIONS.consult.rows(1200, 1200)).toBe('1.200 linhas.')
    })
  })
}
