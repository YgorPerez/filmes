// @vitest-environment jsdom
// Como o app escolhe (#1000): a post that changes her values shows the new
// ones. The rest of the screen is in the stories' plays.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { ChoiceSettingsScreen } from './choice-settings'
import { CHOICE } from './choice-settings.copy'
import { AT_DEFAULT, CHANGED } from './choice-settings.fixture'

afterEach(cleanup)

it('a post that changes her values shows the new ones, not the old picks', () => {
  const { rerender } = render(<ChoiceSettingsScreen settings={CHANGED} />)

  rerender(<ChoiceSettingsScreen settings={AT_DEFAULT} done="padrao" />)

  const form = screen.getByRole<HTMLFormElement>('form', { name: CHOICE.title })
  const fields = Object.fromEntries(new FormData(form))
  expect(fields['link-director']).toBe('1')
  expect(fields['film-min_votes']).toBe('1000')
})
