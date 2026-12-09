// `/operacoes` for an admin: the console, the push and the evaluation, with
// an answer, a refusal and a failing push.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { parseOperation } from '#/content/operations-form'
import { Operations } from './operations'
import { OPERATIONS } from './operations.copy'
import {
  CONSULT,
  PAGE,
  PUSH_FAILING,
  pending,
  pendingReplay,
} from './operations.fixture'

const meta = {
  component: Operations,
  parameters: { layout: 'fullscreen' },
  args: { page: PAGE, readEvaluation: pending, readReplay: pendingReplay },
} satisfies Meta<typeof Operations>

export default meta

type Story = StoryObj<typeof meta>

const regionOf = (canvasElement: HTMLElement, name: string) =>
  within(canvasElement).getByRole('region', { name })

/** The console sends the SQL as a plain GET of the page. */
const consoleForm = async (canvasElement: HTMLElement) => {
  const area = regionOf(canvasElement, OPERATIONS.consult.title)
  const sql = within(area).getByLabelText('SQL')
  await userEvent.type(sql, 'SELECT 1')
  const form = sql.closest('form')!
  await expect(form.getAttribute('method')).toBe('get')
  await expect(form.getAttribute('action')).toBe('/operacoes')
  await expect(new FormData(form).get('sql')).toBe('SELECT 1')
  await expect(
    within(area).getByRole('button', { name: 'Consultar' }),
  ).toHaveProperty('type', 'submit')
}

/** The evaluation runs from a form, with the grid as a choice. */
const evaluationForm = async (canvasElement: HTMLElement) => {
  const area = regionOf(canvasElement, OPERATIONS.evaluation.title)
  await userEvent.click(within(area).getByLabelText(/combinações de pesos/))
  const button = within(area).getByRole('button', { name: 'Avaliar' })
  const form = button.closest('form')!
  await expect(form.getAttribute('action')).toBe('/operacoes/acao')
  await expect(parseOperation(new FormData(form))).toEqual({
    kind: 'evaluate',
    grid: true,
  })
}

/** The table, NULL apart, and how many rows came. */
const answeredTable = async (canvasElement: HTMLElement) => {
  const area = regionOf(canvasElement, OPERATIONS.consult.title)
  await expect(within(area).getByLabelText('SQL')).toHaveProperty(
    'value',
    CONSULT.sql,
  )
  const table = within(area).getByRole('table')
  await expect(
    within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent),
  ).toEqual(['slug', 'apelido'])
  await expect(
    within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.textContent),
  ).toEqual(['brunoNULL', 'iara7'])
  await expect(within(area).getByRole('status').textContent).toBe(
    'Mostrando as primeiras 2 de 250 linhas. Use LIMIT e OFFSET para ver o resto.',
  )
}

/** Why the console refused, with the code and never the engine's text. */
const readOnlyRefusal = async (canvasElement: HTMLElement) => {
  const alert = within(
    regionOf(canvasElement, OPERATIONS.consult.title),
  ).getByRole('alert')
  await expect(alert.textContent).toContain(
    'O console só lê o banco. Use um SELECT.',
  )
  await expect(alert.textContent).toContain('read_only')
  await expect(alert.textContent).not.toContain('near "x"')
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { name: OPERATIONS.title }),
    ).toBeVisible()
    await consoleForm(canvasElement)
    await evaluationForm(canvasElement)
  },
}

export const ConsultAnswered: Story = {
  args: { page: { ...PAGE, consult: CONSULT } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('table')).toBeVisible()
    await answeredTable(canvasElement)
  },
}

export const ConsultRefused: Story = {
  args: {
    page: {
      ...PAGE,
      consult: {
        sql: 'DROP TABLE x',
        error: { code: 'read_only', message: 'near "x"' },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await readOnlyRefusal(canvasElement)
  },
}

export const PushFailing: Story = {
  args: { page: { ...PAGE, push: PUSH_FAILING }, notice: 'enviado' },
}
