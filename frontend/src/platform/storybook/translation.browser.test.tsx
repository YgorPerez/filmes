import { composeStory } from '@storybook/react-vite'
import { act } from 'react'
import { screen, within } from 'storybook/test'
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
        await userEvent.click(
          await canvas.findByRole('button', { name: /Sample Long/ }),
        )
        const sheet = within(await screen.findByRole('dialog'))
        const translate = await sheet.findByRole('button', {
          name: 'Traduzir',
        })
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
          act(() => translate.click())
          expect(signal?.aborted).toBe(false)
          act(() => {
            vi.advanceTimersByTime(300_000)
          })
          expect(signal?.aborted).toBe(true)
          expect(sheet.getByText('lighthouse')).toBeVisible()
          expect(sheet.getByText(/A tradução não funcionou/)).toBeVisible()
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
