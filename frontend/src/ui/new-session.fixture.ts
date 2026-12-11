// What the Nova Sessão tests share: the options of a form, the form on
// the screen and the readers of what it says and posts.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement, type ComponentProps } from 'react'
import { expect } from 'vite-plus/test'
import { parseSessionRequest } from '#/content/session-request'
import { ADJUST } from './adjust.copy'
import { POPULARITY } from './dj-panel.fixture'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { NewSession } from './new-session'
import { STEPS, type StepScreenId } from './request-step-lines'
import { REQUEST_STEPS } from './request-steps.copy'
import { SESSIONS } from './sessions.copy'
import { POPULAR_TAGS } from './tag-picker.fixture'

// The screen's own props: the test leaves the server module alone.
type Props = ComponentProps<typeof NewSession>
export type RequestOptions = NonNullable<Props['options']>
export type NewSessionDraft = NonNullable<Props['draft']>

export const OPTIONS: RequestOptions = {
  people: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
    { person: 'quim', name: 'Quim', owner: false },
  ],
  moods: ['leve', 'pra rir', 'tenso', 'conhecido', 'desconhecido'],
  noMoods: ['leve', 'pra rir', 'tenso'],
  sliders: [POPULARITY],
  popularTags: POPULAR_TAGS,
  presets: [
    {
      name: 'Noite com as crianças',
      fields: {
        moods: ['leve', 'pra rir'],
        noMoods: ['tenso'],
        child: 0,
        maxDuration: 110,
        noSad: true,
      },
      own: false,
    },
    { name: 'Encontro', fields: { moods: ['tenso'], since: 1990 }, own: false },
    { name: 'Sexta leve', fields: { language: 'pt' }, own: true },
  ],
  today: null,
  lists: { ...GALLERY_OPTIONS, moods: ['leve', 'pra rir', 'tenso'] },
}

export function show() {
  render(createElement(NewSession, { options: OPTIONS }))
  const form = screen.getByRole('form', { name: SESSIONS.form.label })
  return {
    user: userEvent.setup({ delay: null }),
    form: form as HTMLFormElement,
  }
}

export const posted = (form: HTMLFormElement) => {
  expect(form.method).toBe('post')
  expect(new URL(form.action).pathname).toBe('/sessoes/nova/enviar')
  return parseSessionRequest(new FormData(form))
}

export const { form: copy } = SESSIONS

/** The page's status line; the filter sheet's toast region is one too,
 * empty until a filter is taken out. */
export const notice = () => {
  const said = screen
    .getAllByRole('status')
    .find((el) => (el.textContent ?? '') !== '')
  if (said === undefined) throw new Error('no status')
  return said
}

export const sheet = () =>
  within(screen.getByRole('dialog', { name: ADJUST.title, hidden: true }))

/** Opens "Ajustar" (#1157), the sheet with everything but the Climas and
 * the time. */
/** How many things "Ajustar" holds off their default: the count on its
 * button (#1166). */
export const adjustCount = () => {
  // The button names the change (#1353); its description counts them.
  const said = screen
    .getByRole('button', { name: ADJUST.title, hidden: true })
    .getAttribute('aria-describedby')
  const text = said ? document.getElementById(said)?.textContent : ''
  return Number(/\d+/u.exec(text ?? '')?.[0] ?? 0)
}

/** The night on the bar by Recomendar, the request's one summary (#1166). */
export const night = () =>
  (
    document.querySelector('[data-action-bar] p:last-of-type')?.textContent ??
    ''
  ).split(' · ')

/** Opens "Ajustar", in the summary's Ajuste fino (#1480). */
export const openAdjust = async (user: ReturnType<typeof userEvent.setup>) => {
  await goTo(user, 'resumo')
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
}

/** Sets values on the sheet's filters (#989): a tap includes, two
 * exclude; then the foot's button ("Usar filtros · 9 filmes", #1424)
 * closes it. */
export async function onSheet(
  user: ReturnType<typeof userEvent.setup>,
  taps: ReadonlyArray<readonly [string, 1 | 2]>,
) {
  await openAdjust(user)
  for (const [name, times] of taps)
    for (let i = 0; i < times; i++)
      await user.click(
        sheet().getByRole('button', {
          // On, a Clima's chip says "só" or "nada de" first (#1294).
          name: new RegExp(`^(só |nada de )?${name}`),
        }),
      )
  const foot = document.querySelector<HTMLButtonElement>(
    'dialog[open] footer button',
  )
  if (foot) await user.click(foot)
}

/** Calls whoever is not a chip of "Quem vai assistir?" (#1156): her name
 * in the combobox, or "Criar pessoa nova". */
export const call = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) => {
  await user.click(
    screen.getByRole('combobox', { name: new RegExp(copy.others.label) }),
  )
  await user.click(
    within(screen.getByRole('listbox', { name: copy.others.list })).getByRole(
      'option',
      { name },
    ),
  )
}

/** The screen of Pedir filme step by step shown now (#1480), by its
 * question. */
const shownScreen = (): StepScreenId => {
  const title = screen.getByRole('heading', { level: 1 }).textContent
  if (title === REQUEST_STEPS.summary.title) return 'resumo'
  const step = STEPS.find((s) => REQUEST_STEPS.steps[s].title === title)
  if (step === undefined) throw new Error(`no step: ${title}`)
  return step
}

const place = (s: StepScreenId) =>
  s === 'resumo' ? STEPS.length : STEPS.indexOf(s)

/** Walks the flow to `step` (#1480), with Continuar or Voltar, as she
 * would. */
export async function goTo(
  user: ReturnType<typeof userEvent.setup>,
  step: StepScreenId,
) {
  for (let now = shownScreen(); now !== step; now = shownScreen()) {
    const name =
      place(step) > place(now) ? /^(Continuar|Ver o resumo)$/ : 'Voltar'
    await user.click(screen.getByRole('button', { name }))
  }
}

export const NOTE = '6f1c2a90-0000-4000-8000-000000000001'

export const DRAFT: NewSessionDraft = {
  fields: {
    request:
      'a Iara, pelo gosto dela, leve, 3 filmes, até 2h, dos anos 90, nacional',
    attendees: ['iara'],
    rule: 'by',
    by: 'iara',
    moods: ['leve'],
    count: 3,
    maxDuration: 120,
    since: 1990,
    until: 1999,
    language: 'pt',
    child: 7,
    triggers: ['aranha'],
    similar: ['tt9001904'],
    noSlow: true,
    noViolence: true,
    noSad: true,
  },
  reading: {
    understood: ['Presente: Iara', 'Clima: leve'],
    notUnderstood: ['pipoca', 'traz o vinho'],
    ambiguities: [
      {
        field: 'attendees',
        words: 'Teo',
        candidates: [
          { id: 'rosa', label: 'Rosa' },
          { id: 'teo', label: 'Teo' },
        ],
      },
      { field: 'similar', words: 'Amélie', candidates: [] },
    ],
  },
}

export const showDraft = (
  draft: NewSessionDraft,
  similar?: string,
  step?: StepScreenId,
) => {
  render(
    createElement(NewSession, {
      options: OPTIONS,
      draft,
      note: NOTE,
      similar,
      step,
    }),
  )
  return screen.getByRole('form', {
    name: SESSIONS.form.label,
  }) as HTMLFormElement
}
