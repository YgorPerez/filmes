// The name page's address (#3179). The route validates its search with this, in the entry chunk that every page loads, so
// it stays this small: `name-grid.ts` reads the roles, and drops the ones it does not know.

/** The name page's query: the roles that filter it, by comma (`papel=direcao,elenco`), and its order. */
export type NameSearch = {
  readonly papel?: string
  readonly ordem?: 'votos'
}

/** The query of an address. */
export const nameGridSearch = ({
  papel,
  ordem,
}: Record<string, unknown>): NameSearch => ({
  ...(typeof papel === 'string' && { papel }),
  ...(ordem === 'votos' && { ordem }),
})
