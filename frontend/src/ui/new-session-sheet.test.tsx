// @vitest-environment happy-dom
// The Nova Sessão form's list filters (#989), in their steps (#1531), and Mais opções (#346), split
// from `new-session.test.tsx` to keep each file under its time ceiling.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'

import {
  copy,
  night,
  onSheet,
  goTo,
  OPTIONS,
  posted,
  show,
} from './new-session.fixture'
import { REQUEST_STEPS } from './request-steps.copy'
import { SESSIONS } from './sessions.copy'

afterEach(cleanup)

describe('the Nova Sessão form, the filter sheet (#989)', () => {
  it('posts the people the name page sent, as Com (#650)', () => {
    render(<NewSession options={OPTIONS} withPeople="Q9000006" />)
    const form = screen.getByRole('form', { name: SESSIONS.form.label })

    expect(posted(form as HTMLFormElement)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: [],
        withPeople: ['Q9000006'],
      },
    })
  })

  it('keeps the people a draft asked', () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], withPeople: ['Q9000001'] },
          reading: null,
        }}
      />,
    )
    const form = screen.getByRole('form', { name: SESSIONS.form.label })
    expect(posted(form as HTMLFormElement)).toMatchObject({
      ok: { withPeople: ['Q9000001'] },
    })
  })
})

describe('the Nova Sessão form, the filter sheet (#989), second part', () => {
  it('posts Só de and Nada de a Clima and the list filters, each included or excluded', async () => {
    const { user, form } = show()
    await onSheet(user, [
      ['Drama', 1],
      ['Terror', 2],
      ['tenso', 1],
      ['pra rir', 2],
    ])
    // "Só esses climas": the Climas that puxam keep only theirs (#1580).
    await user.click(
      screen.getByRole('switch', {
        name: REQUEST_STEPS.clima.only,
        hidden: true,
      }),
    )
    // The decades are Gênero e época's own chips (#1506, #1531).
    await goTo(user, 'genero')
    await user.click(screen.getByRole('button', { name: 'anos 90' }))

    expect(posted(form)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: ['tenso'],
        onlyMoods: ['tenso'],
        noMoods: ['pra rir'],
        filters: {
          include: { genres: ['Drama'], decades: [1990] },
          exclude: { genres: ['Horror'] },
        },
      },
    })
    // The bar names each filter as the steps do (#1239).
    await goTo(user, 'resumo')
    expect(night()).toEqual(expect.arrayContaining(['Drama', 'sem Terror']))
  })

  it('keeps only a tag’s films, or turns one away', async () => {
    const { user, form } = show()
    await onSheet(user, [
      ['assalto', 1],
      ['loop no tempo', 2],
    ])

    expect(posted(form)).toMatchObject({
      ok: {
        tags: ['heist'],
        onlyTags: ['heist'],
        filters: { exclude: { tags: ['time loop'] } },
      },
    })
  })
})

describe('the Nova Sessão form, the filter sheet (#989), third part', () => {
  it('starts with what a draft asked, Nada de a Clima excluded', async () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], moods: [], noMoods: ['tenso'] },
          reading: { understood: [], notUnderstood: [], ambiguities: [] },
        }}
      />,
    )
    const form = screen.getByRole('form', { name: SESSIONS.form.label })
    // Said on the bar (#1166).
    expect(night()).toContain(copy.night.noMoods(['tenso']))
    expect(posted(form as HTMLFormElement)).toMatchObject({
      ok: { noMoods: ['tenso'] },
    })
  })
})

describe('the Nova Sessão form, Mais opções (#346)', () => {
  it('gives the on/off Restrições one pill shape', async () => {
    const { user } = show()
    await goTo(user, 'limites')
    const shapes = [
      copy.noSlow,
      copy.noViolence,
      copy.noSad,
      copy.watchlistOnly,
    ].map(
      (name) =>
        screen.getByRole('checkbox', { name, hidden: true }).closest('label')
          ?.className,
    )
    expect(new Set(shapes).size).toBe(1)
  })
})
