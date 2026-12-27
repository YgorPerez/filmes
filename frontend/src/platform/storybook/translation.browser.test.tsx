import { composeStory } from '@storybook/react-vite'
import { act } from 'react'
import { expect, it, vi } from 'vite-plus/test'
import meta, { TranslationPreparing } from '../../ui/outside-reviews.stories'

// The translator never answers, even after cancellation.
it('stops waiting, keeps the original and lets the reader try again', async () => {
  let signal: AbortSignal | undefined
  const review = composeStory(
    {
      args: {
        ...TranslationPreparing.args,
        translator: {
          availability: async () => 'available',
          create: (options: { signal: AbortSignal }) => {
            signal = options.signal
            return new Promise<never>(() => undefined)
          },
        },
      },
      play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByText('Resenhas do Trakt'))
        const translate = await canvas.findByRole('button', {
          name: 'Traduzir: Sample Long',
        })
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
          act(() => translate.click())
          expect(signal?.aborted).toBe(false)
          act(() => {
            vi.advanceTimersByTime(300_000)
          })
          expect(signal?.aborted).toBe(true)
          expect(canvas.getByText(/^The lighthouse/)).toBeVisible()
          expect(canvas.getByText(/A tradução não funcionou/)).toBeVisible()
          expect(translate.getAttribute('aria-disabled')).toBe('false')
        } finally {
          vi.useRealTimers()
        }
      },
    },
    meta,
  )
  await review.run()
})
