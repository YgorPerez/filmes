// @vitest-environment jsdom
// "Como chegamos nisso" (#651): the panel's lines for whoever looks and for
// another Presente, and the "previsto" line whose names open it, loading
// once per opening.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { Predicted } from './billboard-card'
import {
  ExplainedPredicted,
  PredictionBreakdownPanel,
} from './prediction-breakdown'
import {
  PredictionBreakdownLoader,
  type LoadPredictionBreakdown,
} from './prediction-breakdown-loader'
import {
  FEW_RATINGS,
  NO_NEIGHBOURS,
  WITH_CALIBRATION,
} from './prediction-breakdown.fixture'

afterEach(cleanup)

describe('PredictionBreakdownPanel', () => {
  it('tells whoever looks how her number came about', () => {
    const { container } = render(
      <PredictionBreakdownPanel breakdown={WITH_CALIBRATION} who="Você" />,
    )

    expect(container.textContent).toContain(
      '12 de 50 pessoas de gosto parecido deram nota a este filme.',
    )
    expect(container.textContent).toContain(
      'Na sua escala, dariam de 6,1 a 9,3; no meio, 8,0.',
    )
    expect(container.textContent).toContain(
      'Cada uma tem por volta de 23 filmes em comum com você.',
    )
    expect(container.textContent).toContain(
      'Antes da Calibração: 8,1 · depois: 7,5',
    )
    expect(container.textContent).toContain(
      'Seus vizinhos dão notas mais altas que você: descontamos 0,7.',
    )
  })

  it('names another Presente, and says when nothing calibrates', () => {
    const { container } = render(
      <PredictionBreakdownPanel breakdown={FEW_RATINGS} who="Iara" />,
    )

    expect(container.textContent).toContain(
      'Na escala de Iara, todas dariam 7,2.',
    )
    expect(container.textContent).toContain('em comum com Iara.')
    expect(container.textContent).toContain(
      'Sem filmes de Iara para comparar, fica a nota dos vizinhos.',
    )
  })

  it('adds when the neighbours rate lower, and holds when they agree', () => {
    const shifted = (shift: number, films: number) =>
      render(
        <PredictionBreakdownPanel
          breakdown={{
            ...WITH_CALIBRATION,
            prediction: {
              ...WITH_CALIBRATION.prediction!,
              calibration: { films, shift },
            },
          }}
          who="Rosa"
        />,
      ).container.textContent

    expect(shifted(0.4, 30)).toContain(
      'Os vizinhos de Rosa dão notas mais baixas que Rosa: somamos 0,4.',
    )
    expect(shifted(0.01, 1)).toContain(
      'Com 1 filme para comparar, a Calibração não mexe nesta nota.',
    )
  })

  it('says there is nothing to explain without neighbours', () => {
    render(<PredictionBreakdownPanel breakdown={NO_NEIGHBOURS} who="Teo" />)

    expect(
      screen.getByText(
        'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
      ),
    ).toBeTruthy()
  })
})

describe('ExplainedPredicted', () => {
  const entries = [
    { slug: 'ygor', label: 'Você', text: '7,5' },
    { slug: 'iara', label: 'Iara', text: '7,2' },
  ]

  it('opens one Presente’s panel at a time, loading as it opens', async () => {
    const load = vi.fn<LoadPredictionBreakdown>((person) =>
      Promise.resolve(person === 'ygor' ? WITH_CALIBRATION : FEW_RATINGS),
    )
    render(
      <ExplainedPredicted
        title="previsto"
        entries={entries}
        film="tt9000601"
        load={load}
      />,
    )
    expect(load).not.toHaveBeenCalled()

    const you = screen.getByRole('button', {
      name: 'Você 7,5: como chegamos nisso',
    })
    fireEvent.click(you)
    expect(you.getAttribute('aria-expanded')).toBe('true')
    await screen.findByText(/descontamos 0,7/)
    expect(load).toHaveBeenCalledWith('ygor', 'tt9000601')

    fireEvent.click(
      screen.getByRole('button', { name: 'Iara 7,2: como chegamos nisso' }),
    )
    await screen.findByText(/Na escala de Iara/)
    expect(screen.queryByText(/descontamos/)).toBeNull()

    fireEvent.click(
      screen.getByRole('button', { name: 'Iara 7,2: como chegamos nisso' }),
    )
    expect(screen.queryByText('Como chegamos nisso')).toBeNull()
  })

  it('says so when the breakdown cannot load', async () => {
    const refused = vi.fn<LoadPredictionBreakdown>(() => Promise.resolve(null))
    const broken = vi.fn<LoadPredictionBreakdown>(() =>
      Promise.reject(new Error('offline')),
    )
    for (const load of [refused, broken]) {
      render(
        <ExplainedPredicted
          title="previsto"
          entries={entries}
          film="tt9000601"
          load={load}
        />,
      )
      expect(screen.getByText('previsto')).toBeTruthy()
      fireEvent.click(
        screen.getByRole('button', { name: 'Você 7,5: como chegamos nisso' }),
      )
      expect(screen.getByRole('status').textContent).toBe('Carregando…')
      expect(
        await screen.findByText('Não deu para carregar a conta agora.'),
      ).toBeTruthy()
      cleanup()
    }
  })
})

describe('Predicted', () => {
  const people = [
    {
      slug: 'ygor',
      name: 'Ygor',
      label: 'Você',
      initial: 'Y',
      color: 1,
      owner: true,
    },
  ]
  const ratings = [{ person: 'ygor', value: 7.47, text: '7,5', raters: 12 }]

  it('opens the panel where the page gives a loader', () => {
    render(
      <PredictionBreakdownLoader
        value={() => Promise.resolve(WITH_CALIBRATION)}
      >
        <Predicted ratings={ratings} people={people} film="tt9000601" />
      </PredictionBreakdownLoader>,
    )

    expect(
      screen.getByRole('button', { name: 'Você 7,5: como chegamos nisso' }),
    ).toBeTruthy()
  })

  it('keeps the hint where it gives none', () => {
    render(<Predicted ratings={ratings} people={people} film="tt9000601" />)

    expect(
      screen.getByRole('button', {
        name: 'Você: pela nota de 12 pessoas de gosto parecido',
      }),
    ).toBeTruthy()
  })
})
