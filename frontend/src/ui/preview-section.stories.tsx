import type { Meta, StoryObj } from '@storybook/react-vite'
import { queryOptions } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { expect, fn, mocked, screen, waitFor, within } from 'storybook/test'
import { Button } from './ds/button'
import { dark } from './ds/theme-decorators'
import { PreviewCard, PreviewSection } from './preview-section'

// The frame of a long section of a title's page (#4517): the rail, "Ver tudo" and its sheet. It asks for its list near
// the screen, and stays as tall as it was whether the list comes or fails.

export default {
  title: 'Title page/PreviewSection',
  decorators: [dark],
  parameters: { axe: true, tapTargets: true },
} satisfies Meta

type Story = StoryObj<{ ask: () => Promise<readonly string[]> }>

const CARD = { width: 'w-44', height: 'h-28' }

const TextCard = ({ name, detail }: { name: string; detail: string }) => (
  <div className="flex size-full flex-col justify-between rounded-md border border-line bg-raised p-3">
    <p className="text-title-s">{name}</p>
    <p className="text-caption text-fg-2">{detail}</p>
  </div>
)

/** The browser has said where `node` is: by then it has told the section, which asked before. */
const looked = (node: Element) =>
  new Promise<void>((resolve) => {
    const observer = new IntersectionObserver(() => {
      observer.disconnect()
      resolve()
    })
    observer.observe(node)
  })

const PLACES = Array.from({ length: 12 }, (_, n) => `Lugar ${n + 1}`)

const read = { times: 0 }

function Section({
  ask,
  children,
}: {
  ask: () => Promise<readonly string[]>
  children?: ReactNode
}) {
  // Each story reads its own list.
  const [key] = useState(() => (read.times += 1))
  return (
    <>
      {children}
      <PreviewSection
        id="lugares"
        words={{
          title: 'Lugares',
          failed: 'Não deu para carregar os lugares.',
        }}
        card={CARD}
        query={queryOptions({ queryKey: ['lugares', key], queryFn: ask })}
        sheet={(places) => <p>{places.join(', ')}</p>}
      >
        {(places) =>
          places.map((place) => (
            <PreviewCard key={place}>
              <TextCard name={place} detail="Onde o filme se passa" />
            </PreviewCard>
          ))
        }
      </PreviewSection>
      <p>Depois da seção</p>
    </>
  )
}

/** The rail by the keyboard, and the whole list in the sheet, which gives the
 * focus back. */
export const Rail: Story = {
  args: { ask: async () => PLACES },
  render: ({ ask }) => <Section ask={ask} />,
  play: async ({ canvas, userEvent }) => {
    const first = await canvas.findByText('Lugar 1')
    const next = await canvas.findByRole('button', { name: 'Próximos' })
    const start = first.getBoundingClientRect().left
    await waitFor(() => expect(next).toBeEnabled())
    next.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() =>
      expect(first.getBoundingClientRect().left).toBeLessThan(start - 100),
    )
    const all = canvas.getByRole('button', { name: 'Ver tudo: Lugares' })
    await userEvent.click(all)
    const sheet = await screen.findByRole('dialog', { name: 'Lugares' })
    await expect(sheet).toHaveTextContent('Lugar 12')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(all).toHaveFocus())
  },
}

const after = (canvas: { getByText: (words: string) => HTMLElement }) =>
  canvas.getByText('Depois da seção').getBoundingClientRect().top

/** What comes after it stays where it is as the list comes. */
let coming = Promise.withResolvers<readonly string[]>()
export const Loading: Story = {
  beforeEach: () => {
    coming = Promise.withResolvers()
  },
  args: { ask: () => coming.promise },
  render: ({ ask }) => <Section ask={ask} />,
  play: async ({ canvas }) => {
    await canvas.findByRole('status')
    const before = after(canvas)
    coming.resolve(PLACES)
    await canvas.findByText('Lugar 1')
    await expect(after(canvas)).toBe(before)
  },
}

/** Nor does it move when the list fails, and when she asks again. */
export const Failed: Story = {
  beforeEach: ({ args }) => {
    mocked(args.ask).mockRejectedValueOnce(new Error('offline'))
  },
  args: { ask: fn(async () => PLACES) },
  render: ({ ask }) => <Section ask={ask} />,
  play: async ({ canvas, userEvent }) => {
    const before = after(canvas)
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Não deu para carregar os lugares.',
    )
    await expect(after(canvas)).toBe(before)
    await userEvent.click(
      canvas.getByRole('button', { name: 'Tentar de novo' }),
    )
    await canvas.findByText('Lugar 1')
    await expect(after(canvas)).toBe(before)
  },
}

/** Two screens down nothing is asked for, until she comes near. */
export const FarAway: Story = {
  args: { ask: fn(async () => PLACES) },
  render: ({ ask }) => (
    <Section ask={ask}>
      <div style={{ height: '250vh' }}>Antes da seção</div>
    </Section>
  ),
  play: async ({ args, canvas }) => {
    await looked(canvas.getByText('Depois da seção'))
    await expect(args.ask).not.toHaveBeenCalled()
    canvas.getByText('Depois da seção').scrollIntoView()
    await canvas.findByText('Lugar 1')
    canvas.getByText('Antes da seção').scrollIntoView()
    canvas.getByText('Depois da seção').scrollIntoView()
    await expect(args.ask).toHaveBeenCalledOnce()
  },
}

const SAGAS = {
  Trilogia: { places: PLACES.slice(0, 3), here: 1 },
  Universo: { places: PLACES, here: 8 },
}

function Sagas() {
  const [saga, choose] = useState<keyof typeof SAGAS>('Universo')
  const { places, here } = SAGAS[saga]
  return (
    <PreviewSection
      id="sagas"
      words={{ title: 'Sagas' }}
      card={CARD}
      query={{ queryKey: ['sagas', saga], initialData: places }}
      start={here}
      rail={saga}
      above={() => (
        <div className="flex gap-2">
          {(['Trilogia', 'Universo'] as const).map((name) => (
            <Button
              key={name}
              size="seat"
              selected={name === saga}
              onClick={() => choose(name)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
    >
      {(list) =>
        list.map((place, n) => (
          <PreviewCard key={place}>
            <TextCard name={place} detail={n === here ? 'Este' : 'Outro'} />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}

/** Chips over a rail that opens at a card of its own, each time. */
export const OpensAtACard: Story = {
  render: () => <Sagas />,
  play: async ({ canvas, userEvent }) => {
    const inSight = () =>
      waitFor(() => {
        const rail = canvas.getByRole('region', { name: 'Sagas' })
        const here = canvas.getByText('Este').getBoundingClientRect()
        const { left, right } = rail.getBoundingClientRect()
        return expect(here.left >= left && here.left < right).toBe(true)
      })
    await inSight()
    // Only Embla lights this arrow: it is there now, and the card still in sight.
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: 'Anteriores' })).toBeEnabled(),
    )
    await inSight()
    await userEvent.click(canvas.getByRole('button', { name: 'Trilogia' }))
    await inSight()
    await userEvent.click(canvas.getByRole('button', { name: 'Universo' }))
    await inSight()
  },
}
