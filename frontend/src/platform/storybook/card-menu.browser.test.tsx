import { composeStory } from '@storybook/react-vite'
import { useState } from 'react'
import { screen, within } from 'storybook/test'
import { expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { CardMenu } from '../../ui/ds/card-menu'
import { preloadSheet } from '../../ui/ds/sheet'
import { FinderCard } from '../../ui/ds/finder-card'
import { EpisodeMenuButton, EpisodeSheet } from '../../ui/episode-menu'

// Exercise the card's episode slot with the regular episode sheet. The
// tracking picker in To Watch normally stays inline.
function Episode() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <EpisodeMenuButton
        label="Opções do episódio"
        open={open}
        show={() => setOpen(true)}
      />
      <EpisodeSheet name="Episódio" open={open} close={() => setOpen(false)}>
        <a href="#episode">Ver episódio</a>
      </EpisodeSheet>
    </>
  )
}

const film = { id: '1', title: 'Cais', kind: 'show' } as const
const card = composeStory(
  {
    render: () => (
      <div className="w-48">
        <CardMenu
          film={film}
          href="#show"
          row="continuar"
          episodes={() => <Episode />}
        >
          <a href="#show" aria-label={film.title}>
            <FinderCard wide menu film={film} />
          </a>
        </CardMenu>
      </div>
    ),
  },
  { title: 'Card with episode sheet' },
)

it('Escape closes only the top sheet and restores each opener and the page scroll in turn', async () => {
  // Load both chunks before timing keyboard interactions. ReplayedClick
  // exercises opening the card without a preceding focus or pointer event.
  await Promise.all([import('../../ui/ds/card-options'), preloadSheet()])
  await card.run()
  const overflow = () => getComputedStyle(document.documentElement).overflow
  const original = overflow()
  const trigger = screen.getByRole('button', { name: 'Opções: Cais' })
  trigger.focus()
  await userEvent.keyboard('{Enter}')
  const parent = await screen.findByRole('dialog', { name: 'Cais' })
  const episode = within(parent).getByRole('button', {
    name: 'Opções do episódio',
  })
  episode.focus()
  await userEvent.keyboard('{Enter}')
  const child = await screen.findByRole('dialog', { name: 'Episódio' })
  await expect.poll(() => child.contains(document.activeElement)).toBe(true)
  expect(overflow()).toBe('hidden')

  // Only a trusted Escape reaches the browser's native dialog cancel.
  await userEvent.keyboard('{Escape}')
  await expect.poll(() => child.hasAttribute('open')).toBe(false)
  expect(parent.hasAttribute('open')).toBe(true)
  await expect.poll(() => document.activeElement === episode).toBe(true)
  expect(overflow()).toBe('hidden')

  await userEvent.keyboard('{Escape}')
  await expect.poll(() => parent.hasAttribute('open')).toBe(false)
  await expect.poll(() => document.activeElement === trigger).toBe(true)
  expect(overflow()).toBe(original)
})
