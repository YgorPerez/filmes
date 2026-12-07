// @vitest-environment happy-dom
import type { RestoreReport } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { RestorePackage } from './my-data-restore'
import { MY_DATA_RESTORE } from './my-data-restore.copy'

afterEach(cleanup)

const TOKEN = '6f1c2d3e-4a5b-4c6d-8e7f-901234567890'

const NONE = {
  vetoes: 0,
  adjustments: 0,
  stated: 0,
  seen: 0,
  groupPicks: 0,
  watchlist: 0,
  imports: 0,
  programs: 0,
  episodes: 0,
  favorites: 0,
}

const REPORT: RestoreReport = {
  person: 'beto',
  from: 'ana',
  sameAccount: false,
  dryRun: true,
  added: { ...NONE, seen: 12, vetoes: 1 },
  kept: { ...NONE, stated: 1 },
  ignored: {
    sessions: 2,
    people: 1,
    social: 0,
    households: 0,
    devices: 0,
  },
}

it('lists what the package brings, and confirms that same upload', () => {
  render(<RestorePackage token={TOKEN} preview={REPORT} />)
  const form = screen.getByRole('form', {
    name: MY_DATA_RESTORE.previewTitle,
  })

  expect(
    within(form)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['12 Já vistos (com ou sem nota)', '1 Veto'])
  expect(within(form).getByText(MY_DATA_RESTORE.fromOther('ana'))).toBeTruthy()
  expect(within(form).getByText(MY_DATA_RESTORE.kept(1))).toBeTruthy()
  expect(
    within(form).getByText(/2 Sessões do pacote não voltam/u).textContent,
  ).toContain('1 arquivo de outras Pessoas')
  const fields = new FormData(form as HTMLFormElement)
  expect([...fields.entries()]).toEqual([
    ['acao', 'confirmar'],
    ['restaurar', TOKEN],
  ])
  expect(
    within(form).getByRole('button', { name: MY_DATA_RESTORE.confirm }),
  ).toBeTruthy()
})

it('with nothing new, says so and has no Restaurar', () => {
  render(
    <RestorePackage
      token={TOKEN}
      preview={{
        ...REPORT,
        sameAccount: true,
        added: NONE,
        ignored: {
          sessions: 0,
          people: 0,
          social: 0,
          households: 0,
          devices: 0,
        },
      }}
    />,
  )

  expect(screen.getByText(MY_DATA_RESTORE.nothing)).toBeTruthy()
  expect(screen.queryByText(MY_DATA_RESTORE.fromOther('ana'))).toBeNull()
  expect(
    screen.queryByRole('button', { name: MY_DATA_RESTORE.confirm }),
  ).toBeNull()
})

it('without a preview, asks for the ZIP, and says what the last post did', () => {
  const { rerender } = render(<RestorePackage preview={null} done />)
  expect(screen.getByRole('status').textContent).toBe(MY_DATA_RESTORE.done)
  const form = screen.getByRole('form', { name: MY_DATA_RESTORE.title })
  expect(form.getAttribute('enctype')).toBe('multipart/form-data')

  rerender(<RestorePackage preview={null} refusal="nao-e-pacote" />)
  expect(
    screen.getByText(MY_DATA_RESTORE.refusals['nao-e-pacote']),
  ).toBeTruthy()

  // A token whose upload is gone: the alert, and the upload again.
  rerender(<RestorePackage token={TOKEN} preview={null} refusal="expirou" />)
  expect(screen.getByRole('alert').textContent).toBe(
    MY_DATA_RESTORE.refusals.expirou,
  )
  expect(screen.getByRole('form', { name: MY_DATA_RESTORE.title })).toBeTruthy()
})

it('counts in the singular and the plural', () => {
  render(
    <RestorePackage
      token={TOKEN}
      preview={{
        ...REPORT,
        kept: { ...NONE, seen: 3 },
        ignored: {
          sessions: 1,
          people: 1,
          social: 1,
          households: 0,
          devices: 0,
        },
      }}
    />,
  )
  expect(screen.getByText(MY_DATA_RESTORE.kept(3))).toBeTruthy()
  expect(screen.getByText(MY_DATA_RESTORE.ignored(1, 2)).textContent).toContain(
    '1 Sessão do pacote não volta',
  )
  expect(MY_DATA_RESTORE.ignored(0, 1)).toBe(
    '1 arquivo de outras Pessoas, do Diário, das Listas, de quem você segue, das Casas e dos aparelhos não volta.',
  )
})
