// @vitest-environment happy-dom
// The tag picker in Nova Sessão's Painel (#588): what it posts is what the
// server reads (`parseSessionRequest`). The tag search, a server function,
// is faked at its edge.
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { parseSessionRequest } from '#/content/session-request'
import { ADJUST } from './adjust.copy'
import { POPULARITY } from './dj-panel.fixture'
import { NewSession } from './new-session'
import { goTo } from './new-session.fixture'
import { SESSIONS } from './sessions.copy'
import { TAG_PICKER } from './tag-picker.copy'
import { POPULAR_TAGS } from './tag-picker.fixture'

vi.mock('#/content/tag-search', async () => {
  const { searchFixtureTags } = await import('./tag-picker.fixture')
  return {
    searchTagsFor: (text: string) =>
      text === 'falha'
        ? Promise.reject(new Error('down'))
        : searchFixtureTags(text),
  }
})

afterEach(cleanup)

const OPTIONS = {
  people: [{ person: 'bruno', name: 'Bruno', owner: true }],
  moods: ['leve'],
  noMoods: [],
  presets: [],
  sliders: [POPULARITY],
  popularTags: POPULAR_TAGS,
  today: null,
}

const form = () =>
  screen.getByRole('form', { name: SESSIONS.form.label }) as HTMLFormElement

const posted = () => parseSessionRequest(new FormData(form()))

/** What the bar by Recomendar says after who is coming: the tags are
 * named there (#1166). */
const line = () =>
  (
    document.querySelector('[data-action-bar] p:last-of-type')?.textContent ??
    ''
  )
    .split(' · ')
    .slice(1)
    .join(' · ')

const field = () => screen.getByRole('searchbox', { name: TAG_PICKER.label })

// the tag picker:
it('adds a tag the search finds, by its pt-BR label, and it pulls', async () => {
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()
  // In the summary's Ajuste fino (#1480).
  await goTo(user, 'resumo')
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  await user.type(field(), 'loop{Enter}')
  const result = await screen.findByRole('button', {
    name: TAG_PICKER.add('loop temporal'),
  })
  expect(result.textContent).toContain('time loop')
  await user.click(result)

  expect(field()).toHaveProperty('value', '')
  expect(posted()).toMatchObject({ ok: { tags: ['time loop'] } })
  expect(posted()).not.toHaveProperty('ok.onlyTags')
  expect(line()).toBe('loop temporal')
})

it('starts with the draft’s tags, labelled as the popular ones', () => {
  render(
    <NewSession
      options={OPTIONS}
      draft={{
        fields: {
          attendees: ['bruno'],
          tags: ['heist'],
          onlyTags: ['time loop'],
        },
        reading: null,
      }}
      note="n"
    />,
  )
  expect(posted()).toMatchObject({
    ok: { tags: ['heist', 'time loop'], onlyTags: ['time loop'] },
  })
  // The "só" tag is a list filter too: the bar counts it after the pulled
  // one (#1166).
  expect(line()).toBe('assalto · + 1 filtro')
})
