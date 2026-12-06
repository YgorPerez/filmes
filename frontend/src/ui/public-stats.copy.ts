// The words of the Estatísticas and the Retrospectiva on a Perfil (#627).

export const PUBLIC_STATS = {
  back: (name: string) => `← ${name}`,
  /** Nothing she may show. */
  empty: (name: string) => `${name} ainda não tem nenhum filme visto.`,
  /** The Perfil's way to them. */
  link: 'Estatísticas',
} as const
