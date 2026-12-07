// @vitest-environment jsdom
// The Casa pages (#487): the list, the new-Casa form and a Casa's page.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { HouseholdScreen } from './household'
import { HOUSEHOLD, HOUSEHOLD_LIST, PEOPLE } from './households.fixture'
import { HouseholdList, NewHousehold } from './households'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const links = () =>
  screen
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')])

describe('HouseholdList', () => {
  it('links each Casa with its members, and Nova Casa', () => {
    render(<HouseholdList households={HOUSEHOLD_LIST} />)
    expect(links()).toEqual([
      ['Pessoas', '/pessoas'],
      ['Casa do BrunoBruno, Iara e Teo', '/casas/casa-do-bruno'],
      ['Vôlei de domingoVera', '/casas/volei'],
      ['Nova Casa', '/casas/nova'],
    ])
  })

  it('says when she is in none, and what happened', () => {
    render(<HouseholdList households={[]} deleted gone />)
    expect(screen.getByText(/nenhuma Casa/)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Casa excluída')
    expect(screen.getByRole('alert').textContent).toContain('não existe mais')
  })

  it('says when the engine cannot run, with no Nova Casa', () => {
    render(<HouseholdList households={null} />)
    expect(screen.getByRole('alert').textContent).toContain('Não deu')
    expect(screen.queryByRole('link', { name: 'Nova Casa' })).toBeNull()
  })
})

describe('NewHousehold', () => {
  it('posts a name and the Pessoas checked', () => {
    render(<NewHousehold people={PEOPLE} />)
    const form = screen.getByRole('form', { name: 'Nova Casa' })
    expect(form.getAttribute('action')).toBe('/casas/nova/enviar')
    expect(
      within(form)
        .getAllByRole('checkbox')
        .map((box) => (box as HTMLInputElement).value),
    ).toEqual(['iara', 'teo'])
    expect(
      within(form).getByRole('textbox', { name: /Nome da Casa/ }),
    ).toBeTruthy()
  })

  it('marks the name it refused, with the name typed', () => {
    render(<NewHousehold people={[]} refusal="nome-longo" name="Longo" />)
    const name = screen.getByRole('textbox', { name: /Nome da Casa/ })
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect((name as HTMLInputElement).value).toBe('Longo')
    expect(screen.getByText('O nome da Casa vai até 60 letras.')).toBeTruthy()
    expect(screen.getByText(/Ainda não há outras Pessoas/)).toBeTruthy()
  })

  it('says another refusal over the form, and a page that cannot open', () => {
    render(<NewHousehold people={PEOPLE} refusal="pessoa" />)
    expect(screen.getByRole('alert').textContent).toContain('não existe mais')
    cleanup()
    render(<NewHousehold people={null} />)
    expect(screen.queryByRole('form')).toBeNull()
  })
})

describe('HouseholdScreen', () => {
  it('shows the members with their initials, and who can be taken out', () => {
    render(<HouseholdScreen household={HOUSEHOLD} self="bruno" />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Casa do Bruno',
    )
    expect(
      screen.getByText('3 pessoas · criada por Bruno em 1 nov 2026'),
    ).toBeTruthy()
    const members = within(
      screen.getByRole('region', { name: 'Quem está' }),
    ).getAllByRole('listitem')
    expect(members.map((m) => m.textContent)).toEqual([
      'BBrunoDonovocê · último Dono',
      'IIaraTirar',
      'TTeoTirar',
    ])
    // The last Dono has no "Tirar"; the others post their slug.
    const remove = screen.getByRole('form', { name: 'Tirar Iara da Casa' })
    expect(remove.getAttribute('action')).toBe('/casas/casa-do-bruno/acao')
    expect(
      [...new FormData(remove as HTMLFormElement)].map(([k, v]) => [k, v]),
    ).toEqual([
      ['acao', 'tirar'],
      ['pessoa', 'iara'],
    ])
  })

  it('puts in one of the others, renames and deletes with a confirm', () => {
    render(<HouseholdScreen household={HOUSEHOLD} self="bruno" />)
    const add = screen.getByRole('form', { name: 'Pôr na Casa' })
    expect(
      within(add)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Escolha uma Pessoa', 'Quim', 'Vera'])
    // No one is picked until she picks (#938).
    const pick = within(add).getByRole('combobox') as HTMLSelectElement
    expect(pick.value).toBe('')
    expect(pick.required).toBe(true)
    const rename = screen.getByRole('form', { name: 'Renomear' })
    expect(
      (within(rename).getByRole('textbox') as HTMLInputElement).value,
    ).toBe('Casa do Bruno')
    expect(
      screen.getByRole('button', { name: 'Excluir “Casa do Bruno” de vez' }),
    ).toBeTruthy()
  })
})

describe('HouseholdScreen, more', () => {
  it('says what happened, and opens the rename on a refused name', () => {
    render(
      <HouseholdScreen
        household={{ ...HOUSEHOLD, others: [] }}
        self="bruno"
        notice="posta"
        refusal="nome"
      />,
    )
    expect(screen.getByRole('status').textContent).toBe('Pessoa posta na Casa.')
    expect(screen.getByText('A Casa precisa de um nome.')).toBeTruthy()
    expect(document.getElementById('renomear')?.hasAttribute('open')).toBe(true)
    expect(
      screen.getByText('Todas as Pessoas já estão nesta Casa.'),
    ).toBeTruthy()
  })

  it('names the last Dono for another member, and each form waits while it posts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
    )
    render(<HouseholdScreen household={HOUSEHOLD} self="iara" />)
    const bruno = screen
      .getAllByRole('listitem')
      .find((row) => row.textContent?.includes('Bruno'))
    expect(bruno?.textContent).toContain('último Dono')
    expect(bruno?.textContent).not.toContain('você')
    const forms = [
      ['Tirar Teo da Casa', 'Tirando…'],
      ['Pôr na Casa', 'Pondo…'],
      ['Renomear', 'Gravando…'],
      ['Excluir Casa', 'Excluindo…'],
    ] as const
    const pick = within(
      screen.getByRole('form', { name: 'Pôr na Casa' }),
    ).getByRole('combobox') as HTMLSelectElement
    pick.value = 'quim'
    for (const [form, busy] of forms) {
      const posting = screen.getByRole('form', {
        name: form,
      }) as HTMLFormElement
      // The Pessoa to put in is chosen first: the select starts on none.
      const who = posting.querySelector('select')
      if (who) fireEvent.change(who, { target: { value: 'quim' } })
      posting.requestSubmit()
      expect(
        await within(posting).findByRole('button', { name: busy }),
      ).toHaveProperty('disabled', true)
    }
  })

  it('says another refusal at the top, and a page that cannot open', () => {
    render(
      <HouseholdScreen
        household={HOUSEHOLD}
        self="bruno"
        refusal="ultimo-dono"
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('último Dono')
    cleanup()
    render(<HouseholdScreen household={null} self="bruno" />)
    expect(screen.getByRole('alert').textContent).toContain('Não deu')
  })
})
