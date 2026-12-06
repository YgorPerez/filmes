// The words of the top bar's search box and of `/buscar` (#476).

export const SEARCH = {
  label: 'Buscar filmes e pessoas',
  placeholder: 'Buscar',
  /** The key that brings the box from anywhere on the page. */
  shortcut: 'Atalho: tecla /',
  list: 'Sugestões',
  all: (query: string) => `Ver tudo para “${query}”`,
  title: 'Buscar',
  lead: 'Filmes pelo título em português ou no original, e diretores, roteiristas e atores pelo nome, sem ligar para acento.',
  submit: 'Buscar',
  empty: 'Escreva um título ou um nome para buscar.',
  results: (query: string) => `Resultado para “${query}”`,
  /** The last searches and opened films, with the box empty (#659). */
  recent: {
    list: 'Buscas recentes',
    clear: 'Limpar',
  },
} as const
