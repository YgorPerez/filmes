// @vitest-environment jsdom
// A Casa's Padrões (#489) on its page, the Casa chips on Nova Sessão and the
// Casa on the Sessions list.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { HouseholdChips } from './household-chips'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { HouseholdDefaultsSection } from './household-defaults'
import { HouseholdScreen } from './household'
import { ERA, POPULARITY } from './dj-panel.fixture'
import { HOUSEHOLD } from './households.fixture'
import { SessionList } from './sessions'

afterEach(cleanup)

const CHOICES = {
  moods: ['leve', 'tenso'],
  noMoods: ['assustador'],
  sliders: [POPULARITY, ERA],
}

// HouseholdDefaultsSection:
it('says the Padrões in a line and posts the form with Nova Sessão’s fields', () => {
  render(
    <HouseholdDefaultsSection
      slug="casa-do-bruno"
      defaults={{
        moods: ['leve'],
        noMoods: ['assustador'],
        child: 7,
        since: 1990,
        until: 1999,
        language: 'pt',
        unseen: true,
        noSlow: true,
      }}
      choices={CHOICES}
    />,
  )
  expect(
    screen.getByText(
      'leve · nada assustador · com criança de 7 anos · desde 1990 · até 1999 · idioma pt · nada lento · nada repetido',
    ),
  ).toBeTruthy()
  const form = screen.getByRole('form', { name: 'Mudar os padrões' })
  expect(form.getAttribute('action')).toBe('/casas/casa-do-bruno/padroes')
  const checked = within(form)
    .getAllByRole('checkbox')
    .filter((box) => (box as HTMLInputElement).checked)
    .map((box) => (box as HTMLInputElement).name)
  expect(checked).toEqual(['sem-ja-visto', 'sem-lento'])
  // The Climas are one row of three-state chips (#1040).
  const data = new FormData(form as HTMLFormElement)
  expect(data.getAll('climas')).toEqual(['leve'])
  expect(data.getAll('sem-climas')).toEqual(['assustador'])
  expect(
    within(form).getByRole('button', { name: /^leve/ }).dataset.state,
  ).toBe('include')
  expect(
    within(form).getByRole('button', { name: /^assustador/ }).dataset.state,
  ).toBe('exclude')
  expect((within(form).getByRole('combobox') as HTMLSelectElement).value).toBe(
    '7',
  )
})

it('includes, excludes and frees a Clima in one row, and a Clima that cannot be Nada de skips it (#1040)', () => {
  render(
    <HouseholdDefaultsSection
      slug="casa-do-bruno"
      defaults={{}}
      choices={{ ...CHOICES, moods: ['leve', 'conhecido'], noMoods: ['leve'] }}
    />,
  )
  const form = screen.getByRole('form', { name: 'Mudar os padrões' })
  // conhecido is a step of the Painel's slider: no chip.
  expect(within(form).queryByRole('button', { name: /^conhecido/ })).toBeNull()
  const leve = within(form).getByRole('button', { name: /^leve/ })
  const posted = () => {
    const data = new FormData(form as HTMLFormElement)
    return [data.getAll('climas'), data.getAll('sem-climas')]
  }
  fireEvent.click(leve)
  expect(posted()).toEqual([['leve'], []])
  fireEvent.click(leve)
  expect(posted()).toEqual([[], ['leve']])
  fireEvent.click(leve)
  expect(posted()).toEqual([[], []])
  // The Painel is behind "Ajustar o Painel", as in Nova Sessão.
  expect(
    within(form).getByRole('link', { name: 'Ajustar o Painel' }),
  ).toBeTruthy()
})

it('offers Só o que temos once the Casa has Serviços, or already has it (#500)', () => {
  const { rerender } = render(
    <HouseholdDefaultsSection
      slug="casa-do-bruno"
      defaults={{}}
      choices={CHOICES}
    />,
  )
  expect(screen.queryByRole('checkbox', { name: 'Só o que temos' })).toBeNull()
  rerender(
    <HouseholdDefaultsSection
      slug="casa-do-bruno"
      defaults={{}}
      choices={CHOICES}
      hasServices
    />,
  )
  expect(
    screen.getByRole('checkbox', { name: 'Só o que temos' }),
  ).toHaveProperty('checked', false)
  cleanup()
  render(
    <HouseholdDefaultsSection
      slug="casa-do-bruno"
      defaults={{ noSad: true, onlyOurs: {} }}
      choices={CHOICES}
    />,
  )
  expect(screen.getByText('nada triste · só no que vocês têm')).toBeTruthy()
  expect(
    screen.getByRole('checkbox', { name: 'Só o que temos' }),
  ).toHaveProperty('checked', true)
})

it('puts the Painel’s steps first in the line and starts each slider there (#505)', () => {
  render(
    <HouseholdDefaultsSection
      slug="casa-do-bruno"
      defaults={{ moods: ['leve'], panel: { popularity: 4 } }}
      choices={CHOICES}
    />,
  )
  expect(screen.getByText('Desconhecido · leve')).toBeTruthy()
  const form = screen.getByRole('form', { name: 'Mudar os padrões' })
  const sliders = within(form).getAllByRole('slider') as HTMLInputElement[]
  expect(sliders.map((s) => [s.name, s.value])).toEqual([
    ['painel-popularity', '4'],
    ['painel-era', '3'],
  ])
  fireEvent.change(sliders[1]!, { target: { value: '5' } })
  expect((sliders[1] as HTMLInputElement).value).toBe('5')
  expect(
    (form.querySelector('input[name="painel-era-padrao"]') as HTMLInputElement)
      .value,
  ).toBe('3')
})

describe('HouseholdDefaultsSection, saving', () => {
  it('says when there are none, when saved, refused, and when the Climas cannot load', () => {
    const { rerender } = render(
      <HouseholdDefaultsSection
        slug="casa-do-bruno"
        defaults={{}}
        choices={CHOICES}
        saved
      />,
    )
    expect(screen.getByText(/Sem padrões/)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Padrões salvos.')
    rerender(
      <HouseholdDefaultsSection
        slug="casa-do-bruno"
        defaults={{}}
        choices={CHOICES}
        refusal="anos"
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('1870 e 2100')
    expect(screen.getByText('Mudar os padrões').closest('details')?.open).toBe(
      true,
    )
    rerender(
      <HouseholdDefaultsSection
        slug="casa-do-bruno"
        defaults={{}}
        choices={null}
      />,
    )
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Não deu')
  })

  it('sits on the Casa page between the members and the bottom folds', () => {
    render(
      <HouseholdScreen
        household={HOUSEHOLD}
        self="bruno"
        defaults={{ choices: CHOICES }}
      />,
    )
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
    expect(headings).toEqual([
      'Quem está',
      'Padrões',
      'Serviços',
      'Sessões da Casa',
    ])
  })
})

describe('HouseholdChips', () => {
  const HOUSEHOLDS = [
    {
      household: 'casa-do-bruno',
      name: 'Casa do Bruno',
      members: ['bruno', 'iara'],
      memberNames: ['Bruno', 'Iara'],
      defaults: { moods: ['leve'], panel: { popularity: 5 as const } },
      services: [],
    },
  ]

  it('says nothing under a chosen Casa with no Padrões: the pressed pill is enough (#1166)', () => {
    render(
      <form>
        <HouseholdChips
          households={[{ ...HOUSEHOLDS[0]!, defaults: {} }]}
          chosen="casa-do-bruno"
          busy={false}
        />
      </form>,
    )
    expect(
      screen
        .getByRole('button', { name: 'Casa do Bruno' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(screen.queryByText(/Começando da/u)).toBeNull()
    expect(screen.queryByText(HOUSEHOLD_DEFAULTS.chips.lead)).toBeNull()
  })

  it('offers each Casa as a chip, and keeps the one chosen for the Session', () => {
    const { container, rerender } = render(
      <form>
        <HouseholdChips households={HOUSEHOLDS} busy={false} />
      </form>,
    )
    const chip = screen.getByRole('button', { name: 'Casa do Bruno' })
    expect(chip.getAttribute('name')).toBe('usar-casa')
    expect(chip.getAttribute('value')).toBe('casa-do-bruno')
    expect(chip.getAttribute('aria-pressed')).toBe('false')
    // In the card of who watches (#1156): a group, not a card of its own.
    expect(screen.getByRole('group', { name: 'Casa' })).toBeTruthy()
    expect(screen.queryByRole('heading')).toBeNull()
    expect(container.querySelector('input[name="casa"]')).toBeNull()
    rerender(
      <form>
        <HouseholdChips
          households={HOUSEHOLDS}
          chosen="casa-do-bruno"
          sliders={[POPULARITY]}
          busy={false}
        />
      </form>,
    )
    expect(
      (container.querySelector('input[name="casa"]') as HTMLInputElement).value,
    ).toBe('casa-do-bruno')
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    // Its members are the chips under it; the line says its Padrões.
    expect(
      screen.getByText('Começando da Casa do Bruno · Bem desconhecido · leve'),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Sem Casa' }).getAttribute('value'),
    ).toBe('')
  })

  it('is not there without a Casa', () => {
    const { container } = render(
      <HouseholdChips households={[]} busy={false} />,
    )
    expect(container.textContent).toBe('')
  })
})

describe('the Casa on the Sessions list', () => {
  it('names the Casa a Session started from, or says it was deleted', () => {
    const session = {
      id: '2026-11-20-iara',
      date: '2026-11-20',
      request: 'lá em casa',
      attendees: [{ person: 'bruno', name: 'Bruno', owner: true }],
      recommendation: [],
      open: true,
      chosen: null,
      moods: [],
      constraints: [],
      version: 1,
      toTell: false,
      additions: [],
    }
    render(
      <SessionList
        sessions={[
          { ...session, household: { name: 'Casa do Bruno', deleted: false } },
          { ...session, id: 'b', household: { name: null, deleted: true } },
          { ...session, id: 'c', household: null },
        ]}
      />,
    )
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]?.textContent).toContain('· Casa do Bruno')
    expect(rows[1]?.textContent).toContain('· Casa excluída')
    expect(rows[2]?.textContent).not.toContain('Casa')
  })
})
