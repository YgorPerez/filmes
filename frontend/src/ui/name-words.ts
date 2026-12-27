import type { NamePage, NameRole } from '@filmes/engine'
import { rolesOn, toggleRole } from '#/content/name-grid'
import type { NameSearch } from '#/content/name-search'
import { nameStatement } from '@filmes/finder/title-page'
import { FILM_DETAILS } from './ficha-words'

const ROLES = {
  ...FILM_DETAILS.crew,
  cast: FILM_DETAILS.cast,
  /** Any other job. */
  crew: 'Equipe',
} satisfies Record<NameRole, string>

export const NAME_PAGE = {
  roles: ROLES,
  /** The one grid of the name's titles, each once (#3179). */
  titles: 'Títulos',
  count: (n: number) => (n === 1 ? '1 título' : `${n} títulos`),
  /** The roles over the grid, as filters. */
  filters: 'Papéis',
  /** The new Sessão with the name in "Com" (#650, #930). */
  newSession: (name: string) => `O que assistir com ${name}?`,
  you: 'Você e este nome',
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
  /** The rest of the biography, in place (#3837). */
  more: 'Ler mais',
  less: 'Ler menos',
  biographyFailed: 'A biografia não carregou. Tente de novo.',
  statement: nameStatement,
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Esse nome não está no Catálogo',
    lead: 'Ninguém com esse endereço fez um filme do Catálogo, ou o endereço veio cortado.',
    home: 'Voltar a Explorar',
  },
} as const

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
