// @vitest-environment happy-dom
// The tag picker in Nova Sessão's Painel (#588): what it posts is what the
// server reads (`parseSessionRequest`). The tag search, a server function,
// is faked at its edge.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { parseSessionRequest } from '#/content/session-request'
import { POPULARITY } from './dj-panel.fixture'
import { NewSession } from './new-session'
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

const line = () => screen.getByRole('link', { name: /^Painel:/u }).textContent

const field = () => screen.getByRole('searchbox', { name: TAG_PICKER.label })

describe('the tag picker', () => {
  it('adds a tag the search finds, by its pt-BR label, and it pulls', async () => {
    render(<NewSession options={OPTIONS} />)
    const user = userEvent.setup()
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

  it('switches a chip to “só”, which keeps only its films, and takes it out', async () => {
    render(<NewSession options={OPTIONS} />)
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: TAG_PICKER.add('assalto') }),
    )
    const mode = screen.getByRole('group', { name: TAG_PICKER.mode('assalto') })
    await user.click(
      within(mode).getByRole('button', { name: TAG_PICKER.only }),
    )
    expect(posted()).toMatchObject({
      ok: { tags: ['heist'], onlyTags: ['heist'] },
    })
    expect(line()).toBe('só assalto')

    await user.click(
      within(mode).getByRole('button', { name: TAG_PICKER.pull }),
    )
    expect(posted()).not.toHaveProperty('ok.onlyTags')
    await user.click(
      screen.getByRole('button', { name: TAG_PICKER.remove('assalto') }),
    )
    expect(posted()).not.toHaveProperty('ok.tags')
    expect(
      screen.getByRole('button', { name: TAG_PICKER.add('assalto') }),
    ).toBeTruthy()
  })

  it('says why a search has nothing to pick', async () => {
    render(<NewSession options={OPTIONS} />)
    const user = userEvent.setup()
    await user.type(field(), 'x')
    expect((await screen.findByRole('status')).textContent).toBe(
      TAG_PICKER.short,
    )
    await user.clear(field())
    await user.type(field(), 'zzz')
    await waitForStatus(TAG_PICKER.none)
    await user.clear(field())
    await user.type(field(), 'falha')
    await waitForStatus(TAG_PICKER.failed)
    // A tag already chosen is no result.
    await user.clear(field())
    await user.type(field(), 'assalto')
    await user.click(
      await screen.findByRole('button', { name: TAG_PICKER.add('assalto') }),
    )
    await user.type(field(), 'assalto')
    await waitForStatus(TAG_PICKER.none)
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
    expect(line()).toBe('assalto · só time loop')
  })
})

const waitForStatus = async (text: string) => {
  const found = await screen.findByText(text)
  expect(found.getAttribute('role')).toBe('status')
}
