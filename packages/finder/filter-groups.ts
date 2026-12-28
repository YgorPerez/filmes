import type { Group, Option } from './discovery'
import { EXPLORE_WORDS } from './explore-words.ts'
import {
  AGE_RATING_PARAM,
  ALL_TAGS_PARAM,
  GALLERY_AGE_RATINGS,
  GALLERY_PARAMS,
  KIND_PARAM,
  LIST_GROUPS,
  RATING_PARAM,
  TOP_RATED_PARAM,
  VOTES_PARAM,
  WATCHLIST_PARAM,
} from './filter-fields.ts'
import {
  GALLERY_RATINGS,
  GALLERY_VOTES,
  SORT_LABELS,
  galleryOffered,
  galleryTitle,
  isOrigin,
  type ListOptions,
} from './filter-options.ts'
import { GALLERY_KINDS, KIND_WORDS } from './kind-choices.ts'

// Every filter of Explorar and what it offers, for Filtros on the site, the
// phone and the TV; `filter-layout.ts` says where each one goes. Client-safe.

type Options = ListOptions & {
  topRated: { size: number }
  /** Her Casa's services, or the most common: they come first (#3176). */
  serviceRow?: readonly { id: number }[]
}

const LOOKUPS: readonly string[] = [
  'tags',
  'people',
  'sagas',
  'composers',
  'studios',
]

const choices = (
  values: readonly (number | string)[],
  label: (value: number) => string,
) => values.map((n) => ({ value: String(n), label: label(Number(n)) }))

function listGroups(options: Options): Group[] {
  const lists = galleryOffered(options)
  const row = (options.serviceRow ?? []).map((service) => String(service.id))
  const services = [
    ...row.flatMap((id) => lists.services.filter((s) => s.value === id)),
    ...lists.services.filter((s) => !row.includes(s.value)),
  ]
  return LIST_GROUPS.filter(
    (group) =>
      !['animeSources', 'demographics', 'animeTags'].includes(group) ||
      lists[group].length > 0,
  ).map((group) => ({
    key: GALLERY_PARAMS[group].include,
    exclude: GALLERY_PARAMS[group].exclude,
    title: galleryTitle(group),
    options: group === 'services' ? services : lists[group],
    lookup: LOOKUPS.includes(group),
    ...(isOrigin(group) && { letters: true }),
  }))
}

/** A filter of one value, with what the second tap fills. */
const limit = (
  { include, exclude }: { include: string; exclude: string },
  title: string,
  options: Option[],
): Group => ({ key: include, opposite: exclude, title, options })

export function discoveryGroups(
  options: Options,
  others: readonly { person: string; name: string }[],
): Group[] {
  const words = EXPLORE_WORDS
  const yes = (label: string) => [{ value: 'sim', label }]
  return [
    ...(others.length > 0
      ? [
          {
            key: 'grupo',
            title: 'Assistir com',
            options: others.map((p) => ({ value: p.person, label: p.name })),
          },
        ]
      : []),
    {
      key: KIND_PARAM.include,
      exclude: KIND_PARAM.exclude,
      title: 'Tipo',
      options: GALLERY_KINDS.map((value) => ({
        value,
        label: KIND_WORDS[value],
      })),
    },
    {
      key: 'ordem',
      title: 'Ordem',
      options: Object.entries(SORT_LABELS).map(([value, label]) => ({
        value,
        label,
      })),
    },
    ...listGroups(options),
    {
      key: ALL_TAGS_PARAM,
      title: words.allTagsTitle,
      options: yes(words.allTags),
    },
    limit(
      RATING_PARAM,
      words.rating,
      choices([...GALLERY_RATINGS, 9, 9.5], words.ratingMark),
    ),
    limit(
      VOTES_PARAM,
      words.votes,
      choices(
        [...GALLERY_VOTES, 50_000].sort((a, b) => a - b),
        words.votesOf,
      ),
    ),
    limit(
      AGE_RATING_PARAM,
      words.ageRating,
      GALLERY_AGE_RATINGS.map((badge) => ({
        value: String(badge),
        label: words.ageRatingOf(badge),
      })),
    ),
    {
      key: 'visto',
      title: words.seenYes,
      options: [
        { value: 'sim', label: words.seenYes },
        { value: 'nao', label: words.seenNo },
      ],
    },
    limit(WATCHLIST_PARAM, words.watchlist, yes(words.watchlist)),
    limit(
      TOP_RATED_PARAM,
      words.topRatedTitle,
      yes(words.topRated(options.topRated.size)),
    ),
    {
      key: 'oferta',
      title: words.offers,
      options: Object.entries(words.offerNames).map(([value, label]) => ({
        value,
        label,
      })),
    },
  ]
}
