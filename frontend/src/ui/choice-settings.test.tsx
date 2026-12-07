// @vitest-environment jsdom
// Como o app escolhe (#1000): every control with its line, today's value
// marked "padrão", her values picked, what she changed counted, "Voltar ao
// padrão" only when something is off the default, and what the post said.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ChoiceSettingsLink, ChoiceSettingsScreen } from './choice-settings'
import { CHOICE, CHOICE_DONE, CHOICE_REFUSALS } from './choice-settings.copy'
import { AT_DEFAULT, CHANGED } from './choice-settings.fixture'

afterEach(cleanup)

const form = (name: string) =>
  screen.getByRole('form', { name }) as HTMLFormElement

describe('ChoiceSettingsScreen', () => {
  it('at the default: every value picked is "padrão", and no reset', () => {
    render(<ChoiceSettingsScreen settings={AT_DEFAULT} />)

    const fields = Object.fromEntries(new FormData(form(CHOICE.title)))
    expect(fields).toEqual({
      'film-min_rating': '7',
      'film-min_votes': '1000',
      'show-min_rating': '7',
      'show-min_votes': '1000',
      'link-director': '1',
      'link-writer': '0.8',
      'link-cast': '0.5',
      'link-cinematography': '0.5',
      'link-producer': '0.5',
      'link-series': '1',
      'link-creator': '1',
      'link-genre': '0.3',
      'bonus-imdb_rating': '0.3',
      'bonus-awards': '0.1',
      'bonus-curated_lists': '0.1',
      'bonus-critics': '0.1',
      'bonus-era': '0.2',
    })
    expect(screen.getByText(CHOICE.changed(0))).toBeTruthy()
    expect(screen.queryByRole('form', { name: CHOICE.reset })).toBeNull()
    const director = screen.getByRole('combobox', { name: /Direção/ })
    expect(
      [...(director as HTMLSelectElement).options].map((o) => o.text),
    ).toEqual(['Não conta', 'Menos', 'Padrão', 'Mais', 'Bem mais'])
    expect(screen.getByText('Mesmo diretor ou diretora.')).toBeTruthy()
  })

  it('her values picked, a value off the steps as "Outro", and the reset', () => {
    render(<ChoiceSettingsScreen settings={CHANGED} />)

    const fields = Object.fromEntries(new FormData(form(CHOICE.title)))
    expect(fields['film-min_rating']).toBe('7.5')
    expect(fields['film-min_votes']).toBe('25000')
    expect(fields['link-director']).toBe('2')
    expect(fields['link-cast']).toBe('0.6')
    expect(fields['bonus-critics']).toBe('0')
    const cast = screen.getByRole('combobox', {
      name: /Elenco/,
    }) as HTMLSelectElement
    expect(cast.selectedOptions[0]?.text).toBe('Outro (0,6)')
    const votes = screen.getAllByRole('combobox', {
      name: /Votos mínimos/,
    })[0] as HTMLSelectElement
    expect(votes.selectedOptions[0]?.text).toBe('25.000 votos')
    expect(screen.getByText(CHOICE.changed(5))).toBeTruthy()

    const reset = form(CHOICE.reset)
    expect(reset.getAttribute('action')).toBe('/meu-gosto/como-escolhe/enviar')
    expect(Object.fromEntries(new FormData(reset))).toEqual({ acao: 'padrao' })
  })

  it('a post that changes her values shows the new ones, not the old picks', () => {
    const { rerender } = render(<ChoiceSettingsScreen settings={CHANGED} />)

    rerender(<ChoiceSettingsScreen settings={AT_DEFAULT} done="padrao" />)

    const fields = Object.fromEntries(new FormData(form(CHOICE.title)))
    expect(fields['link-director']).toBe('1')
    expect(fields['film-min_votes']).toBe('1000')
  })

  it('says what the post did', () => {
    render(<ChoiceSettingsScreen settings={CHANGED} done="salvo" />)
    expect(screen.getByRole('status').textContent).toBe(CHOICE_DONE.salvo)
    cleanup()

    render(<ChoiceSettingsScreen settings={CHANGED} refusal="invalido" />)
    expect(screen.getByText(CHOICE_REFUSALS.invalido)).toBeTruthy()
  })

  it('without the engine, says it could not read them', () => {
    render(<ChoiceSettingsScreen settings={null} />)

    expect(screen.getByText(CHOICE.unavailable)).toBeTruthy()
    expect(screen.queryByRole('form')).toBeNull()
  })
})

describe('ChoiceSettingsLink', () => {
  it('goes to the screen', () => {
    render(<ChoiceSettingsLink />)

    expect(
      screen
        .getByRole('link', { name: /Como o app escolhe/ })
        .getAttribute('href'),
    ).toBe('/meu-gosto/como-escolhe')
  })
})
