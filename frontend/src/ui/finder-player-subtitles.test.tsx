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
import {
  PADRAO,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { subtitleLines } from '@filmes/finder/language-lines'
import { subtitleNote } from '@filmes/finder/subtitle-pages'
import type { ListedTrack } from '@filmes/finder/web-player'
import { SubtitlesMenu, type SubtitleTime } from './finder-player-subtitles'

type ExampleTrack = {
  language: string
  from: NonNullable<ListedTrack['origin']>
  provider?: string
  forced?: boolean
  image?: boolean
  synced?: boolean
  sameRelease?: boolean
  on?: boolean
}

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
  languages: [subtitleLanguage, ...subtitleFallbacks],
  only = false,
  time,
  onLook,
}: {
  tracks: readonly ExampleTrack[]
  languages: readonly [string, ...string[]]
  /** "Só estes". */
  only?: boolean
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
      origin: from,
      forced: marks.forced,
      short: subtitleNote({ origin: from, ...marks }),
    }),
  )
  return (
    <SubtitlesMenu
      group={{
        label: 'Legenda',
        value,
        tracks: listed,
        choices: listed.length
          ? [
              { value: 'off', label: 'Desligada' },
              ...subtitleLines(
                listed,
                {
                  subtitleLanguage,
                  subtitleFallbacks,
                  onlySubtitleLanguages: only,
                },
                value,
              ),
            ]
          : [],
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

/** What the panel lists, a line with an arrow as "Português ›". */
const lines = () =>
  [...body().querySelectorAll('label,button,output,p,a')]
    .filter((line) => line.textContent)
    .map((line) =>
      line.getAttribute('data-menu-row') === 'Aparência'
        ? 'Aparência'
        : words(line) + (arrow(line) ? ' ›' : ''),
    )

const arrow = (line: Element) => line.querySelector('[data-line]')

const row = (name: string) =>
  body().querySelector<HTMLElement>(`[data-menu-row="${name}"]`)!
const versions = (name: string) =>
  screen.getByRole('button', { name: 'Versões: ' + name })
const radio = (name: string) =>
  screen.getByRole<HTMLInputElement>('radio', { name })

const focused = () => document.activeElement as HTMLInputElement

afterEach(cleanup)

const several: readonly ExampleTrack[] = [
  { language: 'fr', from: 'embedded', provider: 'OpenSubtitles' },
  { language: 'pt-BR', from: 'imdb', sameRelease: true },
  { language: 'pt-BR', from: 'hash' },
]

it('Desligada, then a line per language, the time of the one that is on, and the look', () => {
  render(<Legenda tracks={several} languages={['pt-BR']} />)
  expect(title()).toBe('Legenda')
  expect(focused()).toBe(radio('Desligada'))
  expect(lines()).toEqual([
    'Desligada',
    'Português · combina com este arquivo ›',
    'Francês · embutida',
    'Subtitles provided by OpenSubtitles.com',
    'Aparência',
  ])
  fireEvent.click(radio('Português, combina com este arquivo'))
  expect(radio('Português, combina com este arquivo').checked).toBe(true)
  expect(lines()).toContain('Legenda fora de tempo?')
})

it('the arrow opens the other versions, whose pick the line then stands for', () => {
  render(<Legenda tracks={several} languages={['pt-BR']} />)
  fireEvent.click(versions('Português'))
  expect(title()).toBe('Português')
  // Neither of these is from OpenSubtitles, which has no credit here.
  expect(lines()).toEqual([
    'Português 1 · mesmo lançamento',
    'Português 2 · combina com este arquivo',
  ])
  fireEvent.click(radio('Português 1, mesmo lançamento'))
  expect(radio('Português 1, mesmo lançamento').checked).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Voltar ao menu' }))
  const line = radio('Português, mesmo lançamento')
  expect(line.checked).toBe(true)
  expect(focused()).toBe(line)
})

it('the keyboard goes from a line to its versions and back', () => {
  render(<Legenda tracks={several} languages={['pt-BR']} />)
  const line = radio('Português, combina com este arquivo')
  line.focus()
  fireEvent.keyDown(line, { key: 'ArrowRight' })
  expect(title()).toBe('Português')
  fireEvent.keyDown(focused(), { key: 'ArrowLeft' })
  expect(title()).toBe('Legenda')
  expect(focused()).toBe(radio('Português, combina com este arquivo'))
  // From the arrow, reached with Tab, ← is the line and not the way out.
  versions('Português').focus()
  fireEvent.keyDown(focused(), { key: 'ArrowLeft' })
  expect(focused()).toBe(radio('Português, combina com este arquivo'))
})

it('Só estes leaves the one that is on until she turns it off', () => {
  render(
    <Legenda
      only
      tracks={[
        { language: 'fr', from: 'embedded', forced: true, on: true },
        { language: 'de', from: 'hash' },
      ]}
      languages={['pt-BR']}
    />,
  )
  expect(lines()).toEqual([
    'Desligada',
    'Francês · forçada',
    'Legenda fora de tempo?',
    'Aparência',
  ])
  fireEvent.click(radio('Desligada'))
  expect(lines()).toEqual([
    'Desligada',
    'Nenhuma legenda nos seus idiomas nesta fonte.',
    'Aparência',
  ])
})

it('a screen reader hears which Spanish and which Portuguese', () => {
  render(
    <Legenda
      tracks={[
        { language: 'es-419', from: 'embedded' },
        { language: 'pt-PT', from: 'imdb' },
      ]}
      languages={['es', 'pt']}
    />,
  )
  expect(
    screen
      .getAllByRole('radio')
      .map((radio) => radio.getAttribute('aria-label')),
  ).toEqual([null, 'Espanhol latino, embutida', 'Português de Portugal'])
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
