import type { FilmPage } from '@filmes/engine'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { MANY_TITLES } from '../../../../packages/finder/story-other-titles'
import { MANY_VIDEOS } from '../../../../packages/finder/story-other-videos'
import { partsOver } from '../../../../packages/finder/story-parts'
import { MANY_RELEASES } from '../../../../packages/finder/story-releases'
import { releasesQuery } from '../film-releases-query'
import { OUTSIDE } from '../outside-reviews.fixture'
import { outsideReviewsQuery } from '../outside-reviews-query'
import { otherTitlesQuery } from '../other-titles-query'
import { otherVideosQuery } from '../other-videos-query'
import { galleryQuery } from '../gallery-pages'
import type { GallerySearch } from '#/content/gallery-search'
import { showPartsQuery } from '../show-parts-query'
import { NEWS } from '../title-news.fixture'
import { newsQuery } from '../title-news-query'
import { similarQuery, similarThemesQuery } from '../similar-titles'
// The tab loads its list when it opens. Here it comes with the story, whose
// waits are for the screen and not for the server that sends the file.
import '../similar-list'
import type { TitleCard } from '@filmes/finder/title-card'
import { SAMPLE_CARDS } from './title-samples.fixture'

const titled = (...ids: string[]) =>
  SAMPLE_CARDS.filter((card) => ids.includes(card.id))

/** The rows of "Por tema" (#3842). */
const THEMES = [
  {
    tags: ['small town'],
    label: 'cidade pequena',
    titles: titled('tt9000601', 'tt0140888', 'tt14961016', 'tt0455944'),
  },
  {
    tags: ['family'],
    label: 'família',
    titles: titled('tt9000601', 'tt0317248', 'tt0140888', 'tt14961016'),
  },
  {
    tags: ['small town', 'family', 'feel-good'],
    label: 'cidade pequena, família, aconchegante',
    titles: titled('tt9000601', 'tt0140888', 'tt14961016', 'tt0455944'),
  },
]

const option = (id: string, label: string, films: number) => ({
  id,
  label,
  films,
})

/** A page of the list past the tab's first titles (#3841). */
const listed = (films: readonly TitleCard[]) => ({
  pages: [
    {
      films: [...films],
      total: films.length,
      next: null,
      options: {
        genres: [
          option('Drama', 'Drama', 64),
          option('Western', 'Faroeste', 9),
        ],
        countries: [option('Q155', 'Brasil', 12)],
        languages: [option('Q5146', 'português', 33)],
        moods: ['leve', 'tenso'],
        services: [{ id: 8, name: 'Netflix' }],
        curatedLists: [],
        awards: [],
        topRated: { size: 250, minVotes: 25_000 },
        tags: [],
        serviceRow: [],
      },
    },
  ],
  pageParams: [undefined],
})

/** What each filter of the stories leaves. */
const NARROWED: readonly [GallerySearch, readonly TitleCard[]][] = [
  [{}, SAMPLE_CARDS],
  [{ visto: 'sim' }, SAMPLE_CARDS.slice(2, 5)],
  [{ visto: 'nao' }, []],
]

/** A decorator: the Parecidos of `page` are read already (#2978). */
export const withSimilar = ({ id, viewer }: FilmPage, themes = THEMES) =>
  function Similar(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() => {
      client.setQueryData(
        similarQuery(id, viewer?.person).queryKey,
        SAMPLE_CARDS.filter((card) => card.id !== id),
      )
      client.setQueryData(
        similarThemesQuery(id, viewer?.person).queryKey,
        themes,
      )
      for (const [search, films] of NARROWED)
        client.setQueryData(
          galleryQuery(search, viewer?.person, { kind: 'similar', id })
            .queryKey,
          listed(films.filter((card) => card.id !== id)),
        )
    })
    return <Story />
  }

/** A decorator: the parts of `page` are read already (#4189). */
export const withParts = (
  { id, seasons, viewer }: FilmPage,
  cuts: Parameters<typeof partsOver>[1],
) =>
  function Parts(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(showPartsQuery(id, viewer!.person).queryKey, {
        show: id,
        parts: partsOver(seasons, cuts).map((part) => ({
          ...part,
          name: null,
          format: 'TV',
          ids: {},
        })),
      }),
    )
    return <Story />
  }

/** A decorator: the videos of `film` besides the trailer are read already
 * (#3838). */
export const withVideos = (film: string) =>
  function Videos(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(otherVideosQuery(film).queryKey, [...MANY_VIDEOS]),
    )
    return <Story />
  }

/** A decorator: the dates of `film` in other countries are read already
 * (#3812). */
export const withReleases = (film: string) =>
  function Releases(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(releasesQuery(film).queryKey, [...MANY_RELEASES]),
    )
    return <Story />
  }

/** A decorator: the reviews of `film` from Trakt are read already (#3833). */
export const withOutsideReviews = (film: string) =>
  function OutsideReviews(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(outsideReviewsQuery(film).queryKey, OUTSIDE),
    )
    return <Story />
  }

/** A decorator: the names of `film` in other countries are read already
 * (#3815). */
export const withOtherTitles = (film: string) =>
  function OtherTitles(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(otherTitlesQuery(film).queryKey, [...MANY_TITLES]),
    )
    return <Story />
  }

/** A decorator: the Notícias of `film` are read already (#4537). */
export const withNews = (film: string) =>
  function News(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() => client.setQueryData(newsQuery(film).queryKey, NEWS))
    return <Story />
  }
