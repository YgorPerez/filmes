// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import {
  cleanup,
  render,
  screen,
  within,
  fireEvent,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import {
  copy,
  DRAFT,
  goTo,
  night,
  notice,
  OPTIONS,
  posted,
  show,
  showDraft,
  NOTE,
} from './new-session.fixture'
import { REQUEST_STEPS } from './request-step-events'
import { DJ_PANEL } from './dj-panel-moods'
import { LIST_FILTERS } from './list-filter-groups'

afterEach(cleanup)

{
  // The Nova Sessão form's Painel and its Climas, and reading a sentence
  // (“Ler”), split from `new-session.test.tsx` to keep each file under its
  // time ceiling.

  const slider = () =>
    screen.getByRole('slider', {
      name: 'Conhecido ou Desconhecido',
      hidden: true,
    })

  // the Nova Sessão form, its Painel:
  it('posts the step the Dono moved a slider to', () => {
    const { form } = show()
    fireEvent.change(slider(), { target: { value: '4' } })
    expect(posted(form)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: [],
        panel: { popularity: 4 },
      },
    })
  })

  it('reads each step by its label, the default marked, and never a number (#933)', () => {
    show()
    expect(slider().getAttribute('aria-valuetext')).toBe(
      `Tanto faz, ${DJ_PANEL.defaultStep}`,
    )
    fireEvent.change(slider(), { target: { value: '5' } })
    expect(slider().getAttribute('aria-valuetext')).toBe('Bem desconhecido')
    const panel = slider().closest('section')
    expect(panel?.textContent).toContain(DJ_PANEL.title)
    expect(panel?.textContent).not.toMatch(/[+−]\d/u)
  })

  it('names each slider by its régua and inks the track from the default, not the left (#971)', () => {
    show()
    const fill = () => [
      slider().style.getPropertyValue('--fill-from'),
      slider().style.getPropertyValue('--fill-to'),
    ]
    expect(fill()).toEqual(['0.5', '0.5'])
    fireEvent.change(slider(), { target: { value: '1' } })
    expect(fill()).toEqual(['0', '0.5'])
    fireEvent.change(slider(), { target: { value: '5' } })
    expect(fill()).toEqual(['0.5', '1'])
  })

  it('puts the Climas on the page, and names them and the Painel on the bar (#933, #1166)', async () => {
    const { user } = show()
    fireEvent.change(slider(), { target: { value: '4' } })
    await goTo(user, 'clima')
    await user.click(screen.getByRole('button', { name: /^leve/u }))
    await goTo(user, 'resumo')
    expect(night()).toEqual([copy.alone, 'leve', 'Desconhecido'])
  })

  it('has one list of Climas, three states each, and “Só esses climas” (#1580)', async () => {
    const { user, form } = show()
    await goTo(user, 'clima')
    const chip = (mood: string) =>
      screen.getByRole('button', {
        name: new RegExp(`^(nada de )?${mood}`, 'u'),
      })
    const only = () =>
      screen.queryByRole('switch', { name: REQUEST_STEPS.clima.only })
    // One list: no "Só de um Clima, ou nada de um" any more.
    expect(
      screen.queryByRole('region', { name: LIST_FILTERS.sessionMoods }),
    ).toBeNull()
    expect(only()).toBeNull()
    // A tap puxa.
    await user.click(chip('leve'))
    expect(chip('leve').dataset.state).toBe('include')
    expect(posted(form)).toMatchObject({ ok: { moods: ['leve'] } })
    expect(posted(form)).not.toMatchObject({
      ok: { onlyMoods: expect.anything() },
    })
    // The switch shows once a Clima puxa, off; on, the Climas are Só de.
    expect(only()?.getAttribute('aria-checked')).toBe('false')
    await user.click(only() as HTMLElement)
    await user.click(chip('pra rir'))
    expect(posted(form)).toMatchObject({
      ok: { moods: ['leve', 'pra rir'], onlyMoods: ['leve', 'pra rir'] },
    })
    await goTo(user, 'resumo')
    expect(
      screen.getByRole('button', { name: /^Clima: só leve e pra rir\./u }),
    ).toBeTruthy()
    // A second tap is nada de, a third back to normal.
    await goTo(user, 'clima')
    await user.click(chip('pra rir'))
    expect(chip('pra rir').dataset.state).toBe('exclude')
    expect(posted(form)).toMatchObject({
      ok: { moods: ['leve'], onlyMoods: ['leve'], noMoods: ['pra rir'] },
    })
    await user.click(chip('pra rir'))
    expect(chip('pra rir').dataset.state).toBe('none')
    // No Clima puxando: the switch goes, and with it the Só de.
    await user.click(chip('leve'))
    expect(only()).toBeNull()
    const ok = (posted(form) as { ok: Record<string, unknown> }).ok
    expect(ok.onlyMoods).toBeUndefined()
    expect(ok.noMoods).toEqual(['leve'])
  })

  it('turns the switch on for a draft’s Só de, its Climas puxando (#1580)', () => {
    const form = showDraft(
      {
        fields: {
          attendees: ['bruno'],
          moods: ['leve'],
          onlyMoods: ['pra rir'],
        },
        reading: null,
      },
      undefined,
      'clima',
    )
    expect(
      screen
        .getByRole('switch', { name: REQUEST_STEPS.clima.only })
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      screen.getByRole('button', { name: /^pra rir/u }).dataset.state,
    ).toBe('include')
    expect(posted(form)).toMatchObject({
      ok: { moods: ['leve', 'pra rir'], onlyMoods: ['pra rir'] },
    })
  })

  it('has no chip for conhecido or desconhecido, the slider’s steps (#933)', () => {
    render(
      <NewSession
        options={OPTIONS}
        draft={{
          fields: { attendees: ['bruno'], moods: ['desconhecido'] },
          reading: null,
        }}
      />,
    )
    for (const mood of ['conhecido', 'desconhecido']) {
      expect(screen.queryByRole('checkbox', { name: mood })).toBeNull()
      expect(screen.queryByRole('button', { name: mood })).toBeNull()
    }
    expect(slider()).toHaveProperty('value', '4')
  })

  it('starts at the step a Clima of the draft names, and at the draft’s panel', () => {
    let form = showDraft({
      ...DRAFT,
      fields: { attendees: ['bruno'], moods: ['leve', 'desconhecido'] },
    })
    expect(posted(form)).toEqual({
      ok: {
        attendees: ['bruno'],
        rule: 'default',
        moods: ['leve'],
        panel: { popularity: 4 },
      },
    })
    cleanup()
    form = showDraft({
      ...DRAFT,
      fields: { attendees: ['bruno'], panel: { popularity: 1 } },
    })
    expect(posted(form)).toMatchObject({ ok: { panel: { popularity: 1 } } })
  })

  describe('reading a sentence (“Ler”)', () => {
    it('comes back with every field “Ler” left, and the sentence kept', () => {
      const form = showDraft(DRAFT)
      expect(posted(form)).toEqual({ ok: DRAFT.fields })
    })

    it('checks exactly the Presentes it left, the Dono too only if there', () => {
      const form = showDraft({
        ...DRAFT,
        fields: { attendees: ['quim'], rule: 'default' },
      })
      expect(posted(form)).toEqual({
        ok: { attendees: ['quim'], rule: 'default', moods: [] },
      })
    })

    it('keeps the form’s defaults for a field it did not leave', () => {
      const form = showDraft({ ...DRAFT, fields: { request: 'pipoca' } })
      expect(posted(form)).toEqual({
        ok: {
          attendees: ['bruno'],
          rule: 'default',
          moods: [],
          request: 'pipoca',
        },
      })
    })
  })

  describe('the form “Ler” filled', () => {
    it('adds the films “Usar” took since to the ones it left, and keeps its note', () => {
      const form = showDraft(
        { ...DRAFT, fields: { similar: ['tt9001904'] } },
        'tt9001904,tt9000101',
      )
      expect(posted(form)).toMatchObject({
        ok: { similar: ['tt9001904', 'tt9000101'] },
      })
      const search = new FormData(form)
      expect([search.get('parecido'), search.get('nota')]).toEqual([
        'tt9001904,tt9000101',
        NOTE,
      ])
    })
  })

  describe('a chip that fills the steps (#1504)', () => {
    it('stays on its step and says what filled them, with no “Tanto faz” on Quem', () => {
      showDraft(
        { ...DRAFT, filled: { by: 'household', name: 'Casa do Bruno' } },
        undefined,
        'quem',
      )
      const quem = within(document.getElementById('passo-quem') as HTMLElement)
      expect(document.getElementById('passo-quem')?.hidden).toBe(false)
      expect(
        quem.getByText(REQUEST_STEPS.filled.household('Casa do Bruno')),
      ).toBeTruthy()
      expect(quem.queryByRole('button', { name: REQUEST_STEPS.any })).toBeNull()
    })
  })

  describe('the form “Ler” filled, unclear titles and nothing understood', () => {
    it('lists the films of an unclear title, each with “Usar”', async () => {
      const form = showDraft(
        {
          fields: { similar: ['tt9000101'] },
          reading: {
            understood: [],
            notUnderstood: [],
            ambiguities: [
              {
                field: 'similar',
                words: 'Reprise',
                candidates: [
                  { id: 'tt9012601', label: 'Reprise (2011)' },
                  { id: 'tt9012602', label: 'Reprise (2004)' },
                ],
              },
            ],
          },
        },
        undefined,
        // "Ler" comes back on the step it was tapped on (#1504).
        'quem',
      )
      expect(
        screen.getByText(copy.reading.similarAmbiguous('Reprise')),
      ).toBeTruthy()
      expect(notice().textContent).not.toContain('Reprise')
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Usar Reprise (2004)' }))
      expect(new FormData(form).get('parecido')).toBe('tt9000101,tt9012602')
    })

    it('says when it understood nothing', () => {
      showDraft(
        {
          fields: {},
          reading: {
            understood: [],
            notUnderstood: ['pipoca'],
            ambiguities: [],
          },
        },
        undefined,
        'quem',
      )
      const said = notice().textContent
      expect(said).toContain(copy.reading.nothing)
      expect(said).toContain(copy.reading.notUnderstood(['pipoca']))
    })
  })
}
