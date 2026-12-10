// The Recomendação's warnings in words for whoever looks at the Cartaz
// (#1036): a source with no key names the environment variable to set,
// which only the server's operator can act on. The page says what it
// means for the films; the variable stays in the server's log.

/** "TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem
 * capa, ...": the engine's warning for a source with no key. */
const NO_KEY = /^\S+ sem chave de API \(defina FILMES_\w+\); (.+)$/su

/** "sem a chave do TMDB (FILMES_TMDB_CHAVE)", inside another warning. */
const NAMED_KEY = /sem a chave do (\S+) \(FILMES_\w+\)/gu

/** What the TMDB's missing key costs the Cartaz, said once. */
const NO_TMDB = 'os filmes saem sem capa, sem título em português e sem sinopse'

/** What OMDb's absence costs a Session with a child, after "; ": the
 * engine's words for the log, jargon on the page (#1094). */
const CHILD_COST = '; filmes sem classificação local saem da Sessão com criança'

/** The `child` Restrição as the Cartaz knows it: the highest rating it
 * lets in, on the engine's scale (L, 6, 10...), and the age it reads. */
export type ChildLimit = { readonly maxRating?: string; readonly age?: number }

/** The child's rule as the parent reads it (#1212), in ClassInd's steps
 * and with the age, so it agrees with the cards' badges: "Criança de 13
 * anos: só entram filmes com classificação conhecida até 12." ClassInd has
 * no 6: the engine's 6 (ages 6 to 9) lets in the free films and the ones
 * another country rates from 6, said in those words and never as the
 * badge's 10 next to a child under 10 (#1277). */
const childRule = ({ maxRating, age }: ChildLimit = {}) => {
  const who = age === undefined || age === 0 ? '' : `Criança de ${age} anos: `
  const only = who === '' ? 'Só entram' : 'só entram'
  if (maxRating === undefined)
    return `${who}${only} filmes com classificação conhecida.`
  if (maxRating === 'L')
    return `${who}${only} filmes livres, com classificação conhecida.`
  if (maxRating === '6')
    return `${who}${only} filmes livres ou que outro país libera a partir de 6 anos, com classificação conhecida.`
  return `${who}${only} filmes com classificação conhecida até ${maxRating}.`
}

/** Whether a warning is about the server's setup, not the night. */
export const isSetupWarning = (warning: string) =>
  NO_KEY.test(warning) || /\(FILMES_\w+\)/u.test(warning)

/** The warning without the environment's words. `child` is the `child`
 * Restrição's limit. */
function plainWarning(warning: string, child?: ChildLimit): string {
  if (warning.endsWith(CHILD_COST)) return childRule(child)
  const noKey = NO_KEY.exec(warning)
  if (noKey) {
    const cost = noKey[1]!.trim()
    if (cost === NO_TMDB) return 'Capas e sinopses voltam daqui a pouco.'
    return `Agora, ${cost.replace(/\.$/u, '')}.`
  }
  return warning.replace(NAMED_KEY, 'sem o $1 agora')
}

/** The warnings in plain words, each once, in their order. */
export const plainWarnings = (
  warnings: readonly string[],
  child?: ChildLimit,
) => [...new Set(warnings.map((w) => plainWarning(w, child)))]

/** The billboard request's child limit, for `plainWarnings`. */
export const childLimitOf = (request?: {
  readonly childMaxRating?: string
  readonly childAge?: number
}): ChildLimit => ({
  ...(request?.childMaxRating !== undefined && {
    maxRating: request.childMaxRating,
  }),
  ...(request?.childAge !== undefined && { age: request.childAge }),
})

/** A kept film a redo took out, as the engine says it ("Cais 3 saiu:
 * passa de 1h40.", #1352; the older "saiu mesmo mantido" too): the page
 * lists these under their own heading. */
export const isKeptLeft = (warning: string) =>
  / saiu(?: mesmo mantido)?: |, apesar de mantido: /u.test(warning)

/** A kept film that left, under "Saíram da lista" (#1407): the heading
 * says it left, so the line says only the film and why ("Cais 3 · passa
 * de 1h40"). */
export const keptLeftLine = (warning: string) =>
  warning
    .replace(/ saiu(?: mesmo mantido)?: |, apesar de mantido: /u, ' · ')
    .replace(/\.$/u, '')
