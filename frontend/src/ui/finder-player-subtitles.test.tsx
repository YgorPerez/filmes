// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import golden from '../../../packages/finder/subtitle-pages-golden.json' with { type: 'json' }
import {
  PADRAO,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { subtitleNote } from '@filmes/finder/subtitle-pages'
import type { ListedTrack } from '@filmes/finder/web-player'
import { SubtitlesMenu, type SubtitleTime } from './finder-player-subtitles'

type Example = (typeof golden.cases)[number]
type ExampleTrack = {
  language: string
  from: string
  provider?: string
  forced?: boolean
  image?: boolean
  synced?: boolean
  sameRelease?: boolean
  on?: boolean
}

const ORIGINS = {
  file: 'embedded',
  hash: 'hash',
  imdb: 'imdb',
  translated: 'translated',
} as const

const still = () => undefined
const at = (change: Partial<SubtitleTime> = {}): SubtitleTime => ({
  value: '0,0 s',
  less: still,
  more: still,
  original: still,
  sync: undefined,
  again: still,
  ...change,
})

function Legenda({
  tracks,
  languages,
  time,
  onLook,
}: {
  tracks: readonly ExampleTrack[]
  languages: readonly string[]
  time?: SubtitleTime
  onLook?: (look: SubtitleAppearance) => void
}) {
  const on = tracks.findIndex((track) => track.on)
  const [value, setValue] = useState(on < 0 ? 'off' : String(on))
  const [appearance, setAppearance] = useState(PADRAO)
  const change = (look: SubtitleAppearance) => {
    setAppearance(look)
    onLook?.(look)
  }
  const listed = tracks.map(
    ({ from, language, provider, ...marks }, index): ListedTrack => ({
      value: String(index),
      language,
      provider,
      description: '',
      short: subtitleNote({
        origin: ORIGINS[from as keyof typeof ORIGINS],
        ...marks,
      }),
    }),
  )
  return (
    <SubtitlesMenu
      group={{
        label: 'Legenda',
        value,
        tracks: listed,
        languages,
        choices: listed.length ? [{ value: 'off', label: 'Desligada' }] : [],
        empty: 'Nenhuma legenda disponível nesta fonte.',
        choose: setValue,
      }}
      time={time ?? at({ sync: tracks[on]?.synced ? 'synced' : undefined })}
      look={{ appearance, change, preview: still }}
      onClose={still}
    />
  )
}

const dialog = () => screen.getByRole('dialog')
const title = () => within(dialog()).getByRole('heading').textContent
const body = () => dialog().querySelector('[data-menu-body]')!

/** A line's own words: its name, then its note after a dot. */
function words(line: Element) {
  const radio = line.querySelector('input[type=radio]')
  if (radio) {
    const name = radio.getAttribute('aria-label')
    if (!name) return line.textContent
    // The name on the screen; the note as the screen reader has it.
    const [, note] = name.split(', ')
    const shown = line.querySelector('[data-name]')!.textContent
    return note ? `${shown} · ${note}` : shown
  }
  const row = line.querySelector('[data-note]')
  if (!row) return line.textContent
  return line.textContent.replace(row.textContent, ' · ' + row.textContent)
}

const lines = () =>
  [...body().querySelectorAll('label,button,output,p,a')]
    .filter((line) => line.textContent)
    .map((line) =>
      line.getAttribute('data-menu-row') === 'Aparência'
        ? 'Aparência'
        : words(line),
    )

const opens = (line: string) =>
  /\(\d+\)$|^Legenda fora de tempo\?$|^Aparência$/.test(line)

const row = (name: string) =>
  body().querySelector<HTMLElement>(`[data-menu-row="${name}"]`)!

const focused = () => document.activeElement as HTMLInputElement

/** Opens every line that leads to a page, and comes back to it. */
function visit(example: Example, seen: Set<string>) {
  const pages: Record<string, string[] | undefined> = example.pages
  for (const line of lines().filter(opens)) {
    const page = line.replace(/ \(\d+\)$/, '')
    fireEvent.click(row(page))
    expect(title()).toBe(page)
    seen.add(page)
    // A page the table does not list only has to open and come back.
    expect(lines()).toEqual(pages[page] ?? lines())
    if (page !== 'Aparência') visit(example, seen)
    fireEvent.keyDown(focused(), { key: 'ArrowLeft' })
    expect(focused()).toBe(row(page))
  }
}

afterEach(cleanup)

it.each(golden.cases)('Legenda: $name', (example) => {
  render(<Legenda tracks={example.tracks} languages={example.languages} />)
  expect(title()).toBe('Legenda')
  expect(lines()).toEqual(example.pages.Legenda)
  // With no line to pick, the focus stays on the ×.
  const first = focused().closest('label')
  expect(first && words(first)?.split(' · ')[0]).toBe(example.focus)
  const seen = new Set(['Legenda'])
  visit(example, seen)
  expect([...seen]).toEqual(expect.arrayContaining(Object.keys(example.pages)))
})

const many = Array.from({ length: 5 }, () => ({
  language: 'pt-BR',
  from: 'imdb',
}))

it('a pick on a page only moves the check, and the way back finds the new first page', () => {
  render(<Legenda tracks={many} languages={['pt-BR']} />)
  fireEvent.click(row('Mais em Português'))
  expect(lines()).toEqual(['Português 4', 'Português 5'])
  fireEvent.click(screen.getByRole('radio', { name: 'Português 5' }))
  expect(lines()).toEqual(['Português 4', 'Português 5'])
  expect(screen.getByRole('radio', { name: 'Português 5' })).toHaveProperty(
    'checked',
    true,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Voltar ao menu' }))
  expect(lines()).toContain('Português 5')
  expect(lines()).toContain('Mais em Português (1)')
  expect(focused()).toBe(row('Mais em Português'))
})

it('when the line that opened the page is gone, the subtitle that is on takes the focus', () => {
  render(<Legenda tracks={many.slice(1)} languages={['pt-BR']} />)
  fireEvent.click(row('Mais em Português'))
  fireEvent.click(screen.getByRole('radio', { name: 'Português 4' }))
  fireEvent.click(screen.getByRole('button', { name: 'Voltar ao menu' }))
  expect(row('Mais em Português')).toBeNull()
  expect(focused().getAttribute('aria-label')).toBe('Português 4')
})

it('a screen reader hears which Spanish and which Portuguese', () => {
  render(
    <Legenda
      tracks={[
        { language: 'es-419', from: 'file' },
        { language: 'pt-PT', from: 'imdb' },
      ]}
      languages={['es', 'pt']}
    />,
  )
  expect(
    screen
      .getAllByRole('radio')
      .map((radio) => radio.getAttribute('aria-label')),
  ).toEqual([null, 'Espanhol latino 1, embutida', 'Português de Portugal 1'])
})

it('the page of the time moves the subtitle, syncs it and gives its own time back', () => {
  const time = at({
    value: '+0,3 s',
    sync: 'reading',
    less: vi.fn<() => void>(),
    more: vi.fn<() => void>(),
    original: vi.fn<() => void>(),
    again: vi.fn<() => void>(),
  })
  render(
    <Legenda
      tracks={[{ language: 'pt-BR', from: 'imdb', on: true }]}
      languages={['pt-BR']}
      time={time}
    />,
  )
  act(() => row('Legenda fora de tempo?').click())
  const less = screen.getByRole('button', {
    name: 'Adiantar a legenda 0,1 segundo',
  })
  const more = screen.getByRole('button', {
    name: 'Atrasar a legenda 0,1 segundo',
  })
  expect(focused()).toBe(less)
  expect(screen.getByText('+0,3 s')).toBeTruthy()
  // ← and → go between the two, and only from − does ← leave the page.
  fireEvent.keyDown(less, { key: 'ArrowRight' })
  expect(focused()).toBe(more)
  fireEvent.keyDown(more, { key: 'ArrowLeft' })
  expect(focused()).toBe(less)
  fireEvent.click(less)
  expect(time.less).toHaveBeenCalledOnce()
  fireEvent.click(more)
  expect(time.more).toHaveBeenCalledOnce()
  expect(screen.getByText('Sincronizando a legenda pelo áudio…').role).toBe(
    'status',
  )
  fireEvent.click(
    screen.getByRole('button', { name: 'Sincronizar automaticamente' }),
  )
  expect(time.again).toHaveBeenCalledOnce()
  fireEvent.click(
    screen.getByRole('button', { name: 'Voltar ao tempo original' }),
  )
  expect(time.original).toHaveBeenCalledOnce()
})

it('Aparência has a slider for each measure and any colour, and each one changes the look at once', () => {
  let look = PADRAO
  render(
    <Legenda
      tracks={[{ language: 'pt-BR', from: 'imdb', on: true }]}
      languages={['pt-BR']}
      onLook={(next) => (look = next)}
    />,
  )
  fireEvent.click(row('Aparência'))
  const slide = (name: string, value: string) => {
    fireEvent.change(screen.getByRole('slider', { name, hidden: true }), {
      target: { value },
    })
    return screen
      .getByRole('slider', { name, hidden: true })
      .getAttribute('aria-valuetext')
  }
  const paint = (field: string, value: string) =>
    fireEvent.input(screen.getByLabelText(`${field}, Outra cor`), {
      target: { value },
    })
  expect(slide('Tamanho', '87.5')).toBe('87,5%')
  expect(slide('Altura da legenda', '41')).toBe('41%')
  expect(slide('Espessura do contorno', '180')).toBe('180%')
  // With no box there is no colour of it to choose.
  expect(screen.queryByLabelText('Cor do fundo, Outra cor')).toBeNull()
  expect(slide('Opacidade do fundo', '33')).toBe('33%')
  paint('Cor do texto', '#ff5252')
  paint('Cor da borda', '#0d2b52')
  paint('Cor do fundo', '#ffffff')
  expect(look).toEqual({
    ...PADRAO,
    subtitleScale: 87.5,
    subtitlePosition: '41%',
    subtitleEdgeWidth: 180,
    subtitleBackground: 33,
    subtitleColor: '#FF5252',
    subtitleEdgeColor: '#0D2B52',
    subtitleBackgroundColor: '#FFFFFF',
  })
  expect(screen.queryByText('Posição')).toBeNull()
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Estilo' })).getByRole('radio', {
      name: 'Branca',
    }),
  )
  expect(look).toEqual({ ...PADRAO, subtitleColor: '#FFFFFF' })
})
