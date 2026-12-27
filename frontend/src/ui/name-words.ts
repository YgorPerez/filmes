import type { NamePage, NamePerson, NameRole } from '@filmes/engine'
import { facetCount } from '@filmes/finder/facet-page'
import { NAME_WORDS } from '@filmes/finder/name-page'
import { nameTitles, rolesOn, toggleRole } from '#/content/name-grid'
import type { NameSearch } from '@filmes/finder/name-search'
import { nameStatement } from '@filmes/finder/title-page'
import { FILM_DETAILS } from './ficha-words'

const ROLES = {
  ...FILM_DETAILS.crew,
  cast: FILM_DETAILS.cast,
  /** Any other job. */
  crew: 'Equipe',
} satisfies Record<NameRole, string>

export const NAME_PAGE = {
  ...NAME_WORDS,
  roles: ROLES,
  /** The roles over the grid, as filters. */
  filters: 'Papéis',
  /** Her elo weight on a role of the name, said only when it changes the
   * name's films for her: she rated a film of the name in that role
   * (#1598). One short line per elo (#1654): "Direção: conta mais · 1
   * filme com sua nota". Before, a long sentence said each thing twice. */
  weightLine: (role: NameRole, rated: number, factor: number) => {
    const steps: Record<number, string> = {
      0: 'não conta',
      0.5: 'conta menos',
      1.5: 'conta mais',
      2: 'conta bem mais',
    }
    const step =
      steps[factor] ?? `vale ${factor.toLocaleString('pt-BR')} vezes o padrão`
    const films = rated === 1 ? '1 filme' : `${rated} filmes`
    return `${ROLES[role]}: ${step} · ${films} com sua nota`
  },
  changeLinks: 'Mudar',
  changeLinksLabel: 'Mudar em Como o app escolhe',
  /** The person from TMDB (#1536): the photo's text and the birth line. */
  photo: (name: string) => `Foto de ${name}`,
  born: (date: string | null, place: string | null) =>
    date !== null && place !== null
      ? `Nasceu em ${date}, em ${place}.`
      : `Nasceu em ${date ?? place}.`,
  about: 'Sobre',
  statement: nameStatement,
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: NAME_WORDS.unknown,
    lead: NAME_WORDS.unknownLead,
    home: 'Voltar a Explorar',
  },
} as const

/** "3 de novembro de 1971", of "1971-11-03". */
const birthday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** When and where she was born; null when TMDB says neither. */
export const bornLine = (person: NamePerson | null) =>
  person && (person.birthday !== null || person.placeOfBirth !== null)
    ? NAME_PAGE.born(
        person.birthday === null ? null : birthday(person.birthday),
        person.placeOfBirth,
      )
    : null

/** How many titles she has, whatever is filtered, and how many of them the viewer has seen; null for a visitor. */
export function nameCounts(page: NamePage) {
  const titles = nameTitles(page)
  return {
    total: titles.length,
    shows: titles.filter(({ kind }) => kind === 'show').length,
    seen:
      page.viewer &&
      titles.filter(({ viewer }) => viewer?.seen || viewer?.rating != null)
        .length,
  }
}

/** "126 filmes, 12% vistos", for the viewer alone: the grid says how many there are. */
export const seenShare = (page: NamePage) =>
  page.viewer && facetCount(nameCounts(page))

export const nameWeights = (page: NamePage) =>
  page.viewer?.links.flatMap(({ role, factor }) => {
    const rated =
      page.roles
        .find((r) => r.role === role)
        ?.films.filter((f) => f.viewer?.rating != null).length ?? 0
    return rated === 0 ? [] : [NAME_PAGE.weightLine(role, rated, factor)]
  }) ?? []

/** The roles as filters over the grid; none when the name has only one. */
export const roleChoices = (page: NamePage, search: NameSearch) => {
  if (page.roles.length < 2) return []
  const on = new Set(rolesOn(search))
  return page.roles.map(({ role }) => ({
    key: role,
    label: NAME_PAGE.roles[role],
    on: on.has(role),
    next: toggleRole(search, role),
  }))
}
