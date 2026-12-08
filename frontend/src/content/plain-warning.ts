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

/** The child's rule as the parent reads it: "Só entram filmes com
 * classificação conhecida até L." */
const childRule = (maxRating: string | undefined) =>
  maxRating === undefined
    ? 'Só entram filmes com classificação conhecida.'
    : `Só entram filmes com classificação conhecida até ${maxRating}.`

/** Whether a warning is about the server's setup, not the night. */
export const isSetupWarning = (warning: string) =>
  NO_KEY.test(warning) || /\(FILMES_\w+\)/u.test(warning)

/** The warning without the environment's words. `childMax` is the
 * highest rating the `child` Restrição lets in. */
function plainWarning(warning: string, childMax?: string): string {
  if (warning.endsWith(CHILD_COST)) return childRule(childMax)
  const noKey = NO_KEY.exec(warning)
  if (noKey) {
    const cost = noKey[1]!.trim()
    if (cost === NO_TMDB) return 'Sem capas e sinopses agora.'
    return `Agora, ${cost.replace(/\.$/u, '')}.`
  }
  return warning.replace(NAMED_KEY, 'sem o $1 agora')
}

/** The warnings in plain words, each once, in their order. */
export const plainWarnings = (
  warnings: readonly string[],
  childMax?: string,
) => [...new Set(warnings.map((w) => plainWarning(w, childMax)))]
