// "Ajustar" (#1157, map #1151): the one fold of Nova Sessão and Editar o
// pedido, inside the request's form, whose fields post what is on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Adjust, AdjustSection, type AdjustProps } from './adjust'
import { ADJUST } from './adjust.copy'
import { usePanel } from './dj-panel'
import { DJ_PANEL } from './dj-panel.copy'
import { DISCOVERY, ERA, POPULARITY } from './dj-panel.fixture'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { Option } from './kit/option'
import { pressArrowRight } from './press-key.fixture'
import { startingTags } from './tag-chips'
import { POPULAR_TAGS, searchFixtureTags } from './tag-picker.fixture'

const SLIDERS = [POPULARITY, ERA, DISCOVERY]

type Held = Pick<AdjustProps, 'initial' | 'kind' | 'show'> & {
  steps?: Record<string, number>
}

/** The fold in a form, the Painel's state held as the form holds it. */
function Held({ steps, ...rest }: Held) {
  const panel = usePanel(SLIDERS, steps, [], () =>
    startingTags({}, POPULAR_TAGS),
  )
  return (
    <form
      method="post"
      action="#"
      aria-label="Nova Sessão"
      className="bg-canvas p-4 font-ui text-fg"
    >
      <Adjust
        {...rest}
        sliders={SLIDERS}
        tags={{ popular: POPULAR_TAGS, search: searchFixtureTags }}
        panel={panel}
        lists={{ ...GALLERY_OPTIONS, moods: ['leve', 'pra rir', 'tenso'] }}
        count={() => Promise.resolve(87)}
        similar={
          <AdjustSection title="Parecido com um filme?">
            <p className="text-meta text-ink-2">Nenhum filme escolhido.</p>
          </AdjustSection>
        }
        constraints={
          <AdjustSection title="Restrições">
            <div className="flex flex-wrap gap-sm">
              <Option type="checkbox" name="sem-triste" value="sim">
                Nada triste
              </Option>
            </div>
          </AdjustSection>
        }
      />
    </form>
  )
}

const meta = {
  component: Held,
  parameters: { axe: true, tapTargets: true },
  args: { initial: {}, kind: 'film' },
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

const posted = (root: HTMLElement) => {
  const form = root.querySelector('form')
  if (form === null) throw new Error('no form')
  return [...new FormData(form)].map(([k, v]) =>
    typeof v === 'string' ? `${k}=${v}` : k,
  )
}

const sheet = () =>
  within(within(document.body).getByRole('dialog', { name: ADJUST.title }))

/** Nothing moved: the button has no count, and the closed sheet posts the
 * Painel at its defaults. */
export const AllDefault: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: ADJUST.title }),
    ).toHaveTextContent(new RegExp(`^${ADJUST.title}$`, 'u'))
    await expect(posted(canvasElement)).toContain('painel-popularity=3')
  },
}

/** What a draft asked, on the button and in the form. */
export const FromDraft: Story = {
  args: {
    steps: { era: 4 },
    initial: { moods: { tenso: 'exclude' }, genres: { Drama: 'include' } },
  },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: ADJUST.title,
    })
    // The first change named, the others counted (#1353).
    await expect(button).toHaveTextContent('e mais 2')
    await expect(button).toHaveAccessibleDescription(ADJUST.offDefault(3))
    await expect(posted(canvasElement)).toEqual(
      expect.arrayContaining(['genero=Drama', 'sem-climas=tenso']),
    )
  },
}

/** Jumps to the Filtros section, where the foot counts. */
const toFilters = () =>
  userEvent.click(
    within(
      sheet().getByRole('navigation', { name: ADJUST.jumpsLabel }),
    ).getByRole('button', { name: ADJUST.jumps.filters }),
  )

/** The sheet open: the sections in one scroll, a filter taken at the
 * tap, and the count on the foot's button. */
export const Open: Story = {
  args: { show: true },
  play: async ({ canvasElement }) => {
    await expect(
      sheet().getByRole('heading', { name: DJ_PANEL.title }),
    ).toBeVisible()
    // On the Painel, whose réguas are no filters, the foot says Pronto
    // (#1451); at the Filtros, what they leave (#1424).
    await expect(
      sheet().getByRole('button', { name: ADJUST.done }),
    ).toBeVisible()
    await toFilters()
    await userEvent.click(sheet().getByRole('button', { name: /^leve/u }))
    await expect(posted(canvasElement)).toContain('so-climas=leve')
    const use = await sheet().findByRole('button', {
      name: 'Usar filtros · 87 filmes',
    })
    await userEvent.click(use)
    await expect(
      within(canvasElement).getByRole('button', {
        name: ADJUST.title,
        hidden: true,
      }),
    ).toHaveAccessibleDescription(ADJUST.offDefault(1))
  },
}

/** Each régua of the Painel moves a step with ArrowRight (#1450): the
 * form's read at each input no longer puts the old step back. The
 * Descoberta says it in films of the list. */
export const ArrowKeys: Story = {
  args: { show: true },
  play: async ({ canvasElement }) => {
    const next = [
      ['Conhecido ou Desconhecido', 'Desconhecido', 'painel-popularity=4'],
      ['Novo ou Clássico', 'Clássico', 'painel-era=4'],
      [
        'Conhecido do gosto ou Descoberta',
        'Arriscar: 2 de 5 filmes',
        'painel-discovery=4',
      ],
    ] as const
    for (const [name, label, field] of next) {
      const range = sheet().getByRole<HTMLInputElement>('slider', { name })
      await pressArrowRight(range)
      await expect(range).toHaveAttribute('aria-valuetext', label)
      await expect(posted(canvasElement)).toContain(field)
    }
    await expect(sheet().getByText('Arriscar: 2 de 5 filmes')).toBeVisible()
  },
}

/** Séries de TV: the foot counts series. */
export const Shows: Story = {
  args: { kind: 'show', show: true },
  play: async () => {
    await toFilters()
    await expect(await sheet().findByText(/87 séries/u)).toBeVisible()
  },
}
