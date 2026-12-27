import { useState } from 'react'
import { backStep } from './back'
import { onTv, settles } from './story-press'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { TitleCard } from './cinema'
import {
  DisplayChip,
  ExploreChips,
  FiltersChip,
  RateChip,
} from './explore-chips'
import {
  EXPLORE_HIGHLIGHTS,
  exploreChrome,
  type ExploreOptions,
} from './explore-chrome'
import type { Filters } from './discovery'
import { gallerySearch } from './filter-query'
import { releaseSections } from './release-list'
import { ReleaseViews, ReleaseCalendar } from './release-calendar'
import { ReleaseSections } from './release-sections'
import { cardLabel } from './title-card'
import { FILMS } from './story-films'
import { firstLine, menuOver } from './story-menu'
import { PageSkeleton } from './page-skeleton'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { SearchField } from './search-field'
import { TitleSearch } from './title-search'
import type { PosterSize } from './poster-size'
import type { Film } from './screens'
import { pageWidth, posterGrid } from './viewport'
import { useViewport } from './viewport-root'

// Explorar on the phone and the TV (#2716, spec #2709 D5): two rows over
// the cards, as `explore-screen.tsx` lays them out. The search with Filtros
// and Ordenar (#2942), then the chip row, which Dar notas opens (#2970), in
// `EXPLORE_ROW`'s order: the kind, the Destaques, the quick filters and what
// is on. Lançamentos and Chegou keep every one of these buttons. In her shell, on
// the Explorar tab (#2723). On the TV, the search is a button until she
// searches; then it is the field with Buscar beside it.

export default {
  title: 'Screens/Explorar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const OPTIONS: ExploreOptions = {
  genres: [
    { id: 'Drama', label: 'Drama' },
    { id: 'Comedy', label: 'Comédia' },
  ],
  moods: [],
  countries: [],
  languages: [],
  services: [{ id: 8, name: 'Netflix' }],
  awards: [],
  curatedLists: [],
  tags: [],
  topRated: { size: 250 },
  serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
}

const press = () => undefined

/** A film in the cinema, a new season, a show TMDB alone has, and what is
 * coming (#4086). */
const OPENINGS: readonly (Film & { date: string })[] = [
  {
    ...FILMS[0]!,
    date: '2026-11-12',
    secondTitle: 'The Sand Lighthouse',
    release: {
      date: '12 nov',
      place: 'Cinema',
    },
  },
  {
    ...FILMS[3]!,
    episode: undefined,
    position: undefined,
    progress: undefined,
    newSeason: 4,
    date: '2026-11-18',
    release: { date: '18 nov', place: 'Temporada 4' },
  },
  {
    id: 'tmdb-show-65003',
    kind: 'show',
    title: 'Luzes do Porto',
    date: '2026-11-19',
    release: { date: '19 nov', place: 'Netflix' },
    outside: 'https://www.themoviedb.org/tv/65003',
  },
  {
    ...FILMS[2]!,
    seen: undefined,
    date: '2026-12-25',
    release: { date: '25 dez', place: 'Cinema' },
  },
]

/** The facet the last chip opened, for the play below. */
let opened: string | undefined
const openFacet = (key: string) => {
  opened = key
}

function Explore({
  filters,
  television,
  size = 'medium',
  rating = false,
  actor,
  films = FILMS,
}: {
  filters: Filters
  television: boolean
  size?: PosterSize
  rating?: boolean
  actor?: string
  films?: typeof FILMS
}) {
  const highlight = EXPLORE_HIGHLIGHTS.find((key) => key === filters.destaque)
  const chrome = exploreChrome(gallerySearch(filters), OPTIONS, {
    arrivals: true,
    kinds: true,
    ...(highlight && { highlight }),
  })
  const query = filters.q ?? ''
  const search = gallerySearch(filters)
  // As the server lays them out (`releaseDiscovery`).
  const sections =
    filters.destaque === 'lancamentos'
      ? releaseSections(
          OPENINGS.filter(
            ({ kind }) => search.tipo !== 'serie' || kind === 'show',
          ),
          '2026-11-20',
          search,
        ).map(({ items, ...section }) => ({ ...section, films: items }))
      : undefined
  const { width } = useViewport()
  const { cardWidth, posters } = posterGrid(
    pageWidth(width, television),
    television,
    size,
  )
  return (
    <ScreenFrame television={television} tab="explore" layout="wide">
      <View className="flex-row items-center gap-2">
        {television && !query ? (
          <Choice onPress={press}>
            <Text className={label}>Buscar filmes, séries e animes</Text>
          </Choice>
        ) : (
          <TitleSearch value={query} change={press} submit={press}>
            {(field) => (
              <>
                <View className="flex-1">
                  <SearchField
                    field={
                      television ? field : { ...field, placeholder: 'Buscar' }
                    }
                    television={television}
                    level
                  />
                </View>
                {television && (
                  <Choice onPress={press}>
                    <Text className={label}>Buscar</Text>
                  </Choice>
                )}
              </>
            )}
          </TitleSearch>
        )}
        <FiltersChip filters={filters} onPress={press} />
        <DisplayChip
          sort={chrome.sort}
          destaque={filters.destaque}
          television={television}
          onPress={() => openFacet('ordem')}
        />
      </View>
      <ExploreChips
        chrome={chrome}
        actor={actor}
        filters={filters}
        apply={press}
        open={press}
        facet={openFacet}
        television={television}
        lead={<RateChip name="Iara" rating={rating} onPress={press} />}
      />
      {filters.destaque === 'lancamentos' && (
        <ReleaseViews animeCalendar search={filters} change={press} />
      )}
      {sections ? (
        <ReleaseSections
          sections={sections}
          card={(film) => (
            <Choice
              card
              width={cardWidth}
              accessibilityLabel={cardLabel(film)}
              onPress={press}
            >
              <TitleCard
                film={film}
                caption={!posters}
                lettering
                release={film.release}
                outside={!!film.outside}
              />
            </Choice>
          )}
        />
      ) : (
        <View className="flex-row flex-wrap gap-3">
          {films.map((film) => (
            <View key={film.id} testID="poster" style={{ width: cardWidth }}>
              <TitleCard film={film} caption={!posters} lettering />
            </View>
          ))}
        </View>
      )}
    </ScreenFrame>
  )
}

const FILTERED = { tipo: 'filme', genero: 'Drama', ordem: 'nota' }
const RELEASES = { destaque: 'lancamentos' }
const ARRIVALS = { destaque: 'chegou' }

export const Phone = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
}

/** Four to a line are posters alone (#2942). */
export const PhoneSmallPosters = {
  ...phone,
  render: () => <Explore filters={{}} television={false} size="small" />,
}

/** Ordenar stands beside Filtros, whatever the chips do, and opens the
 * order with the size of the posters (#2942). */
export const PhoneOrder = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
  play: async ({ canvas, userEvent }: Play) => {
    opened = undefined
    const order = canvas.getByLabelText('Ordenar e exibir: Nota do IMDb')
    const { left, right, height } = order.getBoundingClientRect()
    if (left < 0 || right > window.innerWidth || height < 44)
      throw new Error('Ordenar is cut or too small')
    await userEvent.click(order)
    if (opened !== 'ordem') throw new Error('Ordenar did not open the order')
  },
}

export const TV = {
  ...tv,
  render: () => <Explore filters={FILTERED} television />,
}

export const TVSearching = {
  ...tv,
  render: () => <Explore filters={{ ...FILTERED, q: 'farol' }} television />,
}

/** Every button of the header is there, whole, in any Destaque, and so is
 * the chip that is on (#2970). */
const wholeHeader =
  (chip: string, mode = 'Dar notas, Iara') =>
  async ({ canvas }: Play) => {
    const row = canvas.getByLabelText(mode).getBoundingClientRect()
    for (const name of [mode, /^Filtros/, /^Ordenar e exibir/, chip]) {
      const seen = () => {
        const box = canvas.getByLabelText(name).getBoundingClientRect()
        const start = name === chip ? row.right : 0
        return box.left >= start && box.right <= window.innerWidth
      }
      for (let n = 0; n < 20 && !seen(); n++)
        await new Promise((done) => setTimeout(done, 50))
      if (!seen()) throw new Error(`${String(name)} is cut`)
    }
  }

/** Each card says when and where its title opens (#4086). */
function inSections({ canvas }: Play) {
  canvas.getByText(/^Já estreou/)
  canvas.getByText(/^3 títulos/)
  canvas.getByText(/^Chegando/)
  canvas.getByText(/^1 título/)
  canvas.getByLabelText(
    /^O Farol de Areia \(2012\), The Sand Lighthouse, 1h44, .*12 nov, Cinema$/,
  )
  canvas.getByLabelText(/^Vila Serena.*18 nov, Temporada 4$/)
  canvas.getByText(/^no TMDB$/)
}

export const PhoneReleases = {
  ...phone,
  render: () => <Explore filters={RELEASES} television={false} />,
  play: async (room: Play) => {
    await wholeHeader('Lançamentos, ligado')(room)
    inSections(room)
  },
}

/** The shows alone, with none coming: the kind stays inside the Lançamentos
 * (#4086). */
export const PhoneReleasesShows = {
  ...phone,
  render: () => (
    <Explore filters={{ ...RELEASES, tipo: 'serie' }} television={false} />
  ),
  play: async (room: Play) => {
    await wholeHeader('Lançamentos, ligado')(room)
    room.canvas.getByLabelText('Séries, incluído')
    room.canvas.getByText(/^2 séries/)
    room.canvas.getByText(/^Nada estreando nos próximos meses/)
  },
}

export const PhoneTopRated = {
  ...phone,
  render: () => <Explore filters={{ maior_nota: 'sim' }} television={false} />,
  play: wholeHeader('Top 250, incluído'),
}

export const PhoneRating = {
  ...phone,
  render: () => (
    <Explore filters={{ tipo: 'anime' }} television={false} rating />
  ),
  play: wholeHeader('Anime, incluído', 'Dar notas, Iara, ligado'),
}

export const TVRating = {
  ...tv,
  render: () => <Explore filters={{ tipo: 'anime' }} television rating />,
  play: wholeHeader('Anime, incluído', 'Dar notas, Iara, ligado'),
}

/** Séries without Anime (#3172): the check, and the strike. */
const NO_ANIME = { tipo: 'serie', 'sem-tipo': 'anime' }

export const PhoneKinds = {
  ...phone,
  render: () => <Explore filters={NO_ANIME} television={false} />,
  play: ({ canvas }: Play) => {
    canvas.getByLabelText('Filmes')
    canvas.getByLabelText('Séries, incluído')
    canvas.getByLabelText('Anime, excluído')
  },
}

export const TVKinds = {
  ...tv,
  render: () => <Explore filters={NO_ANIME} television />,
  play: PhoneKinds.play,
}

/** Below a Nota, not seen, and without the Criterion nor the Top 250
 * (#3173). */
const TAKEN_OUT = {
  'sem-curadoria': 'Q1204187',
  'sem-maior_nota': 'sim',
  'sem-nota': '7',
  visto: 'nao',
}

export const PhoneTakenOut = {
  ...phone,
  render: () => <Explore filters={TAKEN_OUT} television={false} />,
  play: ({ canvas }: Play) => {
    canvas.getByLabelText('Criterion, excluído')
    canvas.getByLabelText('Top 250, excluído')
    canvas.getByLabelText('Nota abaixo de 7')
    canvas.getByLabelText('Não vi, incluído')
    canvas.getByLabelText('Tirar sem Top 250')
  },
}

export const TVTakenOut = {
  ...tv,
  render: () => <Explore filters={TAKEN_OUT} television />,
  play: PhoneTakenOut.play,
}

/** Já vi goes around in place, with no screen of its own (#3173). */
async function seenChip({ canvas, userEvent }: Play) {
  opened = undefined
  await userEvent.click(canvas.getByLabelText('Já vi'))
  if (opened !== undefined) throw new Error('Já vi opened a screen')
}

export const PhoneSeenChip = {
  ...phone,
  render: () => <Explore filters={{}} television={false} />,
  play: seenChip,
}

export const TVReleases = {
  ...tv,
  render: () => <Explore filters={RELEASES} television />,
  play: inSections,
}

export const TVReleasesShows = {
  ...tv,
  render: () => <Explore filters={{ ...RELEASES, tipo: 'serie' }} television />,
  play: ({ canvas }: Play) => {
    canvas.getByLabelText('Séries, incluído')
    canvas.getByText(/^Nada estreando nos próximos meses/)
  },
}

export const PhoneArrivals = {
  ...phone,
  render: () => <Explore filters={ARRIVALS} television={false} />,
  play: wholeHeader('Chegou, ligado'),
}

export const TVArrivals = {
  ...tv,
  render: () => <Explore filters={ARRIVALS} television />,
  play: wholeHeader('Chegou, ligado'),
}

type Play = {
  canvas: {
    getByText: (text: RegExp) => HTMLElement
    queryByText: (text: RegExp) => HTMLElement | null
    getByLabelText: (text: string | RegExp) => HTMLElement
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Gênero opens its facet's full screen (#2770), no menu over the row. */
async function genreChip({ canvas, userEvent }: Play) {
  opened = undefined
  await userEvent.click(canvas.getByText(/^Gênero.*›$/))
  if (opened !== 'genero') throw new Error('Gênero did not open its facet')
  if (document.body.textContent?.includes('Comédia'))
    throw new Error('A menu opened over the row')
}

export const PhoneGenreChip = {
  ...phone,
  render: () => <Explore filters={FILTERED} television={false} />,
  play: genreChip,
}

export const TVGenreChip = {
  ...tv,
  render: () => <Explore filters={FILTERED} television />,
  play: genreChip,
}

export const TVMenuOver = {
  ...tv,
  render: () => <Explore filters={{}} television />,
  play: menuOver('Explorar'),
}

/** More than a line of any size. */
const MANY = [...FILMS, ...FILMS].map((film, i) => ({ ...film, id: 'f' + i }))

/** The posters of a line on the TV, beside the closed menu (#3552). */
const lineOf =
  (count: number) =>
  ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const posters = canvasElement.querySelectorAll('[data-testid="poster"]')
    if (firstLine(posters) !== count)
      throw new Error(firstLine(posters) + ' posters to a line')
  }

export const TVMediumPosters = {
  ...tv,
  render: () => <Explore filters={{}} television films={MANY} />,
  play: lineOf(5),
}

export const TVSmallPosters = {
  ...tv,
  render: () => <Explore filters={{}} television size="small" films={MANY} />,
  play: lineOf(6),
}

/** Explorar on its way: the closed menu and the lines the page will have. */
function Opening() {
  const { width } = useViewport()
  const { cardWidth } = posterGrid(pageWidth(width, true), true, 'medium')
  return (
    <ScreenFrame television tab="explore" layout="wide">
      <PageSkeleton shape="grid" poster={cardWidth} tv />
    </ScreenFrame>
  )
}

export const TVOpening = {
  ...tv,
  render: () => <Opening />,
  play: lineOf(5),
}

const actorTitles = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <Explore
      television={television}
      actor="Yuki Mar"
      filters={{ com: 'Q701', ordem: 'ano' }}
      films={[...FILMS].sort((a, b) => (b.year ?? 0) - (a.year ?? 0))}
    />
  ),
  play: ({
    canvas,
  }: {
    canvas: {
      getByText: (text: string) => HTMLElement
      getByLabelText: (text: string) => HTMLElement
    }
  }) => {
    canvas.getByText('Yuki Mar')
    canvas.getByLabelText('Tirar Yuki Mar')
  },
})
export const AnimePhone = actorTitles(false)
export const AnimeTV = actorTitles(true)

const broadcast = {
  id: 'simkl:931899:1',
  show: 'tt2560140',
  title: 'Attack on Titan',
  season: null,
  number: 1,
  date: '2026-11-19',
  time: '13:30',
  airsAt: '2026-11-19T16:30:00Z',
  source: 'simkl' as const,
  watched: false,
  url: 'https://simkl.com/anime/931899/attack-on-titan',
}

function calendarStory(television: boolean, view: 'week' | 'season') {
  const week = view === 'week'
  return {
    ...(television ? tv : phone),
    render: () => (
      <ScreenFrame television={television} tab="explore" layout="wide">
        <ReleaseCalendar
          search={{ vista: week ? 'semana' : 'temporada' }}
          page={{
            view,
            from: week ? '2026-11-16' : '2026-10-01',
            to: week ? '2026-11-22' : '2026-12-31',
            timeZone: 'America/Sao_Paulo',
            items: [
              broadcast,
              {
                ...broadcast,
                id: 'simkl:931899:2',
                number: 2,
                date: '2026-11-21',
                time: null,
                airsAt: null,
              },
            ],
          }}
          open={press}
          change={press}
          source={press}
        />
      </ScreenFrame>
    ),
    play: ({ canvas }: Play) => {
      canvas.getByText(week ? /^Próxima semana$/ : /^Próxima temporada$/)
      canvas.getByText(/Episódio 2 · Horário a confirmar/)
      canvas.getByLabelText('Simkl · Attack on Titan, episódio 1')
    },
  }
}
export const PhoneWeek = calendarStory(false, 'week')
export const TVWeek = calendarStory(true, 'week')
export const PhoneSeason = calendarStory(false, 'season')
export const TVSeason = calendarStory(true, 'season')

function ReturningWeek({ television }: { television: boolean }) {
  const [screen, setScreen] = useState<{
    kind: 'shelf'
    search: { query: string; broadcast?: string }
    film?: { id: string }
  }>({ kind: 'shelf', search: { query: '' } })
  if (screen.film)
    return (
      <Choice
        onPress={() => {
          const step = backStep(screen, true)
          if (step.step === 'show') setScreen(step.to)
        }}
      >
        <Text className={label}>Voltar</Text>
      </Choice>
    )
  return (
    <ScreenFrame television={television} tab="explore" layout="wide">
      <ReleaseCalendar
        search={{ vista: 'semana' }}
        broadcast={screen.search.broadcast}
        page={{
          view: 'week',
          from: '2026-11-16',
          to: '2026-11-22',
          timeZone: 'America/Sao_Paulo',
          items: Array.from({ length: 24 }, (_, index) => ({
            ...broadcast,
            number: index + 1,
            id: 'simkl:931899:' + (index + 1),
          })),
        }}
        open={(item) =>
          setScreen({
            ...screen,
            film: { id: item.show },
            search: { ...screen.search, broadcast: item.id },
          })
        }
        change={press}
        source={press}
      />
    </ScreenFrame>
  )
}

function returnStory(television: boolean) {
  return {
    ...(television ? tv : phone),
    render: () => <ReturningWeek television={television} />,
    play: ({ canvas, userEvent }: Play) => {
      const check = async () => {
        const episode = () => canvas.getByText(/^Episódio 19 ·/)
        await userEvent.click(episode())
        await userEvent.click(canvas.getByText(/^Voltar$/))
        await settles(() => {
          const row = episode()
          const box = row.getBoundingClientRect()
          if (box.top < 0 || box.bottom > window.innerHeight)
            throw new Error('The episode is out of view')
          const button = row.closest('[role="button"]')
          if (television && (!button || document.activeElement !== button))
            throw new Error('The remote missed the episode')
        })
      }
      return television ? onTv(check) : check()
    },
  }
}

export const PhoneCalendarBack = returnStory(false)
export const TVCalendarBack = returnStory(true)

function withoutSimkl(television: boolean) {
  return {
    ...(television ? tv : phone),
    render: () => (
      <ScreenFrame television={television} tab="explore" layout="wide">
        <ReleaseCalendar
          search={{ vista: 'semana' }}
          page={{
            animeCalendar: false,
            view: 'week',
            from: '2026-11-16',
            to: '2026-11-22',
            timeZone: 'America/Sao_Paulo',
            items: [
              {
                ...broadcast,
                title: 'Horizonte',
                source: 'tmdb',
                season: 1,
                time: null,
                airsAt: null,
                url: null,
              },
            ],
          }}
          open={press}
          change={press}
          source={press}
        />
      </ScreenFrame>
    ),
    play: ({ canvas }: Play) => {
      canvas.getByText(/^Horizonte$/)
      if (canvas.queryByText(/^(Temporada|Anime)$/))
        throw new Error('Disabled calendar controls are visible')
    },
  }
}

export const PhoneWithoutSimkl = withoutSimkl(false)
export const TVWithoutSimkl = withoutSimkl(true)
