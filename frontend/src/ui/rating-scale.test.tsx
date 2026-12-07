// @vitest-environment jsdom
// The one 1–10 scale of a Nota (#923): a labelled group whose cells say
// which Nota they are, as a form's radios or as buttons that rate.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { RatingScale } from './rating-scale'
import { RATING_SCALE } from './rating-scale.copy'

afterEach(cleanup)

describe('RatingScale', () => {
  it('is one labelled group of ten named radios that a form posts', () => {
    const { container } = render(
      <form>
        <RatingScale
          name="nota"
          formValue={(n) => `${n}/10`}
          defaultValue={8}
          none="sem Nota"
        />
      </form>,
    )
    const group = screen.getByRole('group', { name: RATING_SCALE.label })
    const radios = within(group).getAllByRole('radio')
    // Ten Notas and "sem Nota".
    expect(radios).toHaveLength(11)
    expect(
      within(group).getByRole('radio', { name: RATING_SCALE.option(8) }),
    ).toHaveProperty('checked', true)
    fireEvent.click(
      within(group).getByRole('radio', { name: RATING_SCALE.option(3) }),
    )
    const form = container.querySelector('form')
    expect(form && new FormData(form).get('nota')).toBe('3/10')
    fireEvent.click(within(group).getByRole('radio', { name: 'sem Nota' }))
    expect(form && new FormData(form).get('nota')).toBe('')
  })

  it('names the group as the screen says it', () => {
    render(
      <RatingScale name="r" label="Sua nota, de 1 a 10" showLabel={false} />,
    )
    expect(
      screen.getByRole('group', { name: 'Sua nota, de 1 a 10' }),
    ).toBeTruthy()
  })

  it('rates on a tap, the Nota pressed', () => {
    const onRate = vi.fn<(rating: number) => void>()
    render(<RatingScale value={6} onRate={onRate} />)
    const group = screen.getByRole('group', { name: RATING_SCALE.label })
    const six = within(group).getByRole('button', {
      name: RATING_SCALE.option(6),
    })
    expect(six.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(
      within(group).getByRole('button', { name: RATING_SCALE.option(9) }),
    )
    expect(onRate).toHaveBeenCalledWith(9)
  })
})
