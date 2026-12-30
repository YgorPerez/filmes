import { useEffect, useState } from 'react'
import { DeviceEventEmitter, Text } from 'react-native'
import { Choice, label } from './access'
import { CardMenu } from './card-menu'
import { withProgress } from './home'
import { landShown } from './page-frame'
import { onScreen, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { ScreenFrame } from './story-screen'
import { find, holdOk, onTv, type Play, settles } from './story-press'
import { framed, framedLargeText, tv } from './story-rooms'
import { FILM, SHELF, SHOW } from './story-titles'
import { FILMS } from './story-films'
import { type Search, TitleSearch } from './title-search'
import { searchScope } from './tv-title-search'
import { TvSearch } from './tv-search'
import { TvShell } from './tv-shell'
import { PageFrameContext } from './use-landing'

// Buscar on the TV (#2723, path `/buscar`): the live search the rail's
// Buscar opens, as `explore-screen.tsx` draws it for a search
// with no filters. The Finder's keyboard on the left, what she typed over
// it, and the titles that match on the right, each with its menu. Only the
// TV has this page: the phone searches in Explorar's field (Screens/Explorar).

export default {
  title: 'Screens/Buscar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const QUERY = 'farol'

const FOUND = [FILM, SHOW, ...FILMS.slice(1, 3)].map((film) =>
  withProgress(film, SHELF.unfinished ?? []),
)

/** Ordinary titles with every fact a result has, one of them of two lines. */
const FULL = [
  {
    ...FILM,
    title: 'O Farol de Areia e a Última Noite de Verão na Ilha dos Afogados',
    secondTitle: 'The Sand Lighthouse and the Last Night of Summer',
  },
  {
    ...SHOW,
    secondTitle: 'The Quiet Village at the End of the World',
    predicted: { value: 9, confidence: 0.7 },
    imdbRating: 9.5,
  },
]

/** Three lines of posters. */
const MANY = [
  ...FULL,
  ...FILMS.slice(1).map((film) => ({ ...film, id: film.id + '-1' })),
  ...FILMS.map((film) => ({ ...film, id: film.id + '-2' })),
]

const themes = Promise.resolve([
  { label: 'escritores', filters: { tag: 'writers' } },
  { label: 'viagens', filters: { tag: 'travel' } },
])
const names = Promise.resolve([{ label: 'Fabi Luz', filters: { com: 'Q1' } }])

function Buscar({
  films = FOUND,
  interactive = false,
  selected,
}: {
  interactive?: boolean
  films?: typeof FOUND
  selected?: string
}) {
  const [{ query, suggestion }, setSearch] = useState<Search>({
    query: interactive ? '' : QUERY,
  })
  const choose = (text: string, filters?: Search['suggestion']) =>
    setSearch({ query: text, suggestion: filters })
  return (
    // A page that scrolls on its own, as `framed` leaves the TV's Buscar.
    <ScreenFrame television tab="search" scrolls={false}>
      <TitleSearch
        value={query}
        change={interactive ? choose : press}
        submit={(text) => {
          if (interactive && text !== query.trim()) choose(text)
        }}
      >
        {(field) => (
          <TvSearch
            field={field}
            choose={interactive ? choose : press}
            suggestions={interactive ? (query ? names : themes) : undefined}
            films={films}
            selected={selected}
            scope={suggestion?.com ? 'Por pessoa' : searchScope(query)}
            open={press}
            menu={(film, result) => (
              <CardMenu
                film={film}
                row="explore"
                tv
                select={press}
                resume={press}
              >
                {result}
              </CardMenu>
            )}
          >
            {!films.length && (
              <Text className={label}>Nenhum título encontrado.</Text>
            )}
          </TvSearch>
        )}
      </TitleSearch>
    </ScreenFrame>
  )
}

/** No result has a ⋯ (#3423): OK held on it opens the same sheet. */
export const TV = {
  ...tv,
  render: () => <Buscar />,
  play: ({ canvasElement }: { canvasElement: HTMLElement }) => {
    if (canvasElement.querySelector('[aria-label^="Opções: "]'))
      throw new Error('A result has a ⋯')
  },
}

export const TVHeld = {
  ...tv,
  render: () => <Buscar />,
  play: ({ canvasElement }: { canvasElement: HTMLElement }) =>
    holdOk(canvasElement.querySelector('[data-testid="search/first"]')!),
}

export const TVMenuOver = {
  ...tv,
  render: () => <Buscar />,
  play: menuOver('Buscar'),
}

type Room = { canvasElement: HTMLElement }

const posters = (root: Element) => [
  ...root.querySelectorAll<HTMLElement>('[data-testid^="search/"]'),
]

/** The keyboard whole on the screen, at the size it has, with no key's words
 * cut (#3553), and the first line of posters beside it. */
const fits = ({ canvasElement }: Room) => {
  const keys = canvasElement.querySelectorAll(
    '[data-testid^="keyboard/"]:not([data-testid*="/suggestion/"])',
  )
  const results = posters(canvasElement).slice(0, 4)
  if (!keys.length || !results.length) throw new Error('No keys or no results')
  onScreen([...keys, ...results])
  for (const key of keys) uncut(key.parentElement!)
}

export const TVSuggestions = {
  ...tv,
  render: () => <Buscar interactive />,
  play: async ({ canvasElement, userEvent }: Room & Play) => {
    const key = (letter: string) =>
      canvasElement.querySelector<HTMLElement>(
        '[data-testid="keyboard/' + letter + '"]',
      )!
    const button = '[data-testid^="keyboard/edge/suggestion/"]'
    const theme = await find(button, 'Buscar escritores')
    const bottom = key('edge/submit').getBoundingClientRect().bottom
    if (theme.getBoundingClientRect().top < bottom)
      throw new Error('Theme overlaps keys')
    await userEvent.click(key('edge/F'))
    await userEvent.click(key('A'))
    const name = (await find(button, 'Buscar Fabi Luz')) as HTMLElement
    onScreen([name, await find(button, 'Buscar ' + FILM.title)])
    if (key('edge/submit').getBoundingClientRect().bottom !== bottom)
      throw new Error('Keys moved')
    // OK can reach Buscar before the chosen name commits.
    name.click()
    key('edge/submit').click()
    await find('[dir="auto"]', 'Por pessoa')
    await find('[dir="auto"]', 'Fabi Luz')
    // A suggestion replaces the query without a press on a letter.
    await userEvent.click(key('delete'))
    await find('[dir="auto"]', 'Todo o Catálogo')
    await find('[aria-label]', 'Buscar no Catálogo, Fabi Lu')
    await userEvent.click(key('edge/clear'))
    await find(button, 'Buscar escritores')
    const a = key('A')
    // Both presses arrive before React commits the first change.
    a.click()
    a.click()
    key('edge/submit').click()
    await find('[aria-label]', 'Buscar no Catálogo, AA')
    key('delete').click()
    key('delete').click()
    await find(button, 'Buscar escritores')
    a.click()
    key('edge/clear').click()
    key('B').click()
    key('A').click()
    key('delete').click()
    await find('[aria-label]', 'Buscar no Catálogo, B')
    const replace = JSON.stringify({ value: 'XY' })
    DeviceEventEmitter.emit('FinderRemoteText', replace)
    key('delete').click()
    const submit = JSON.stringify({ submit: true })
    DeviceEventEmitter.emit('FinderRemoteText', submit)
    await find('[aria-label]', 'Buscar no Catálogo, X')
  },
}

/** The line over the posters, with the focus on one of them. */
async function lineOf(root: Element, index: number) {
  posters(root)[index].focus()
  for (let frame = 0; frame < 60; frame++) {
    const line = root.querySelector('[data-testid="search-line"]')
    if (line) return line
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No line over the posters')
}

/** Four posters a line, the second line whole on the screen too, and over
 * them everything the focused one is (#3969). */
export const TVFacts = {
  ...tv,
  render: () => <Buscar films={MANY} />,
  play: async (room: Room) => {
    fits(room)
    const root = room.canvasElement
    const all = posters(root)
    onScreen(all.slice(0, 8))
    const top = (piece: Element) => piece.getBoundingClientRect().top
    if (all.findIndex((one) => top(one) > top(all[0])) !== 4)
      throw new Error('Not four posters a line')
    const before = top(all[0])
    const line = await lineOf(root, 1)
    const words = [
      SHOW.title,
      'The Quiet Village at the End of the World',
      'Série',
      String(SHOW.year),
      'temporada',
      'pra você',
      'IMDb 9,5',
    ]
    for (const word of words)
      if (!line.textContent.includes(word)) throw new Error('No ' + word)
    // A short title is whole, whatever the second one takes.
    const title = [...line.querySelectorAll('[dir="auto"]')].find(
      (piece) => piece.textContent === SHOW.title,
    )!
    if (title.scrollWidth > title.clientWidth + 1)
      throw new Error('The title is cut')
    if (line.getBoundingClientRect().height > 26)
      throw new Error('The line takes two')
    onScreen([line])
    if (top(posters(root)[0]) !== before) throw new Error('The posters moved')
  },
}

/** Coming back from a title, before the next arrow. */
export const TVReturn = {
  ...tv,
  render: () => <Buscar selected={SHOW.id} />,
  play: ({ canvasElement }: Room) => {
    const line = canvasElement.querySelector('[data-testid="search-line"]')
    if (
      !line?.textContent.includes(SHOW.title) ||
      !canvasElement.textContent.includes(QUERY)
    )
      throw new Error('The search or its selected title was lost')
  },
}

function KeptSearch() {
  const [started, start] = useState(false)
  const [selected, select] = useState<string>()
  const [detail, show] = useState(false)
  const [backs, back] = useState(0)
  const [opens, count] = useState(0)
  const [query, change] = useState(QUERY)
  const [films, replace] = useState(FOUND)
  const open = (film: { id: string }) => {
    select(film.id)
    count((n) => n + 1)
    show(true)
  }
  useEffect(() => {
    const response = DeviceEventEmitter.addListener('searchAnswer', replace)
    return () => response.remove()
  }, [])
  if (!started)
    return (
      <Choice testID="start" onPress={() => start(true)}>
        <Text>Buscar</Text>
      </Choice>
    )
  return (
    <TvShell
      path={detail ? '/titulo' : '/buscar'}
      beside
      backs={backs}
      screen={{ detail, selected, query, films }}
      draw={(page, frame) =>
        page.detail ? (
          <Choice
            testID="back"
            preferred
            onPress={() => {
              back((n) => n + 1)
              show(false)
            }}
          >
            <Text>
              Voltar {opens} {page.selected}
            </Text>
          </Choice>
        ) : (
          <PageFrameContext value={frame}>
            <TitleSearch
              value={page.query}
              change={(text) => {
                select(undefined)
                change(text)
              }}
              submit={press}
            >
              {(field) => (
                <TvSearch
                  field={field}
                  films={page.films}
                  scope={searchScope(page.query)}
                  selected={page.selected}
                  choose={press}
                  open={open}
                  menu={(film, result, activate) => (
                    <CardMenu
                      film={film}
                      row="explore"
                      tv
                      select={activate}
                      resume={press}
                    >
                      {result}
                    </CardMenu>
                  )}
                >
                  {null}
                </TvSearch>
              )}
            </TitleSearch>
          </PageFrameContext>
        )
      }
    />
  )
}

type Remote = Room &
  Play & {
    userEvent: { keyboard: (keys: string) => Promise<void> }
  }

export const TVKeptReturn = {
  ...tv,
  render: () => <KeptSearch />,
  play: ({ canvasElement, userEvent }: Remote) =>
    onTv(async () => {
      const at = (id: string) =>
        canvasElement.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
      await userEvent.click(at('start'))
      const lands = (piece: HTMLElement) =>
        settles(() => {
          if (!piece || document.activeElement !== piece)
            throw new Error(
              'Unexpected TV focus: ' +
                document.activeElement?.getAttribute('data-testid'),
            )
        })
      await lands(at('keyboard/A'))
      const poster = posters(canvasElement)[1]!
      const move = async (target: HTMLElement, keys: string) => {
        const limit = canvasElement.querySelectorAll('[role="button"]').length
        for (let i = 0; i < limit && document.activeElement !== target; i++)
          await userEvent.keyboard(keys)
        await lands(target)
      }
      await move(poster, '{Tab}')
      // Deliver the answer after the first dropped request. Only the
      // unchanged row can still receive a retry on the original node.
      const reordered = [FOUND[1]!, FOUND[0]!, ...FOUND.slice(2)]
      const removed = FOUND.filter((film) => film.id !== SHOW.id)
      const previous = '{Shift>}{Tab}{/Shift}'
      const responses = [FOUND, reordered, removed, []]
      for (const [index, answer] of responses.entries()) {
        const opened = answer.length ? SHOW : FILM
        const node = document.activeElement as HTMLElement & {
          requestTVFocus(): void
        }
        if (answer === reordered) {
          await holdOk(node)
          await userEvent.click(await find('[role=button]', 'Ver detalhes'))
        } else await userEvent.keyboard('{Enter}')
        await find('[data-testid="back"]', `Voltar ${index + 1} ${opened.id}`)
        await settles(() => {
          if (node.checkVisibility()) throw new Error('Search still visible')
        })
        await lands(at('back'))
        const request = node.requestTVFocus.bind(node)
        let requests = 0
        node.requestTVFocus = () => {
          if (++requests === 1) {
            queueMicrotask(() =>
              DeviceEventEmitter.emit('searchAnswer', answer),
            )
          } else if (answer === FOUND) request()
        }
        await userEvent.keyboard('{Enter}')
        await settles(() => {
          const current = posters(canvasElement)
          const expected = answer.findIndex((film) => film.id === SHOW.id)
          if (!requests || current.length !== answer.length)
            throw new Error('No response during recovery')
          if (!answer.length) {
            if (document.activeElement !== at('keyboard/A'))
              throw new Error('No key after the last poster disappeared')
            return
          }
          if (answer === FOUND && requests < 2)
            throw new Error('No retry after dropped focus')
          if (document.activeElement !== current[Math.max(0, expected)])
            throw new Error('Lost the result during recovery ' + index)
          const title = expected < 0 ? FILM.title : SHOW.title
          if (!at('search-line')?.textContent?.includes(title))
            throw new Error('Wrong focused title')
        })
        node.requestTVFocus = request
        if (answer === removed) {
          const next = posters(canvasElement)[1]!
          await move(next, '{Tab}')
          landShown()
          await lands(next)
          await move(at('search/first'), previous)
        }
      }
      const clear = at('keyboard/edge/clear')
      await move(clear, '{Tab}')
      await userEvent.keyboard('{Enter}')
      await find('[aria-label]', 'Buscar no Catálogo')
      landShown()
      await lands(clear)
    }),
}

/** A search with no title says so, beside the keys. */
export const TVNothing = {
  ...tv,
  render: () => <Buscar films={[]} />,
}

/** The system's font at its largest. */
export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => <Buscar films={FULL} />,
  play: async (room: Room) => {
    fits(room)
    const [first] = posters(room.canvasElement)
    const { top } = first.getBoundingClientRect()
    onScreen([await lineOf(room.canvasElement, 1)])
    if (first.getBoundingClientRect().top !== top)
      throw new Error('The posters moved')
  },
}
