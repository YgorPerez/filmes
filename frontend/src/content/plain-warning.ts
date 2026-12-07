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

/** Whether a warning is about the server's setup, not the night. */
export const isSetupWarning = (warning: string) =>
  NO_KEY.test(warning) || /\(FILMES_\w+\)/u.test(warning)

/** The warning without the environment's words. */
export function plainWarning(warning: string): string {
  const noKey = NO_KEY.exec(warning)
  if (noKey) {
    const cost = noKey[1]!.trim()
    if (cost === NO_TMDB) return 'Sem capas e sinopses agora.'
    return `Agora, ${cost.replace(/\.$/u, '')}.`
  }
  return warning.replace(NAMED_KEY, 'sem o $1 agora')
}

/** The warnings in plain words, each once, in their order. */
export const plainWarnings = (warnings: readonly string[]) => [
  ...new Set(warnings.map(plainWarning)),
]
