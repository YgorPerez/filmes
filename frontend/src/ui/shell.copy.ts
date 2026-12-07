export const SHELL = {
  brand: 'filmes',
  home: 'filmes, início',
  tabs: 'Seções',
  items: {
    home: 'Início',
    sessions: 'Sessões',
    gallery: 'Galeria',
    people: 'Pessoas',
    taste: 'Meu gosto',
  },
  account: (name: string) => `Sua conta: ${name}`,
  signedInAs: 'Entrou com',
  menu: 'Conta',
  /** The pages no tab leads to, in the account menu (#921). */
  pages: {
    feed: 'Feed',
    diary: 'Diário',
    lists: 'Listas',
    stats: 'Estatísticas',
    households: 'Casas',
    releases: 'Lançamentos',
  },
  operations: 'Operações',
  /** Beside Operações in the 240px menu: only "falhando" shows, so the row
   * fits one line at 390; "envio" is read aloud. */
  pushFailing: { hidden: 'envio ', shown: 'falhando' },
  logout: 'Sair',
  /** The way in, on a public page a visitor reads (#594). */
  signIn: 'Entrar',
  /** The strip under the bar while pushes keep failing, for an admin
   * (here, not in `operations.copy`, so the shell does not load the
   * Operações copy, #898). */
  pushBanner: (pending: number, failures: number) =>
    `O envio dos dados falhou ${failures} vezes seguidas. ${pending === 1 ? '1 commit' : `${pending} commits`} na fila.`,
  pushBannerLink: 'Ver Operações',
} as const
