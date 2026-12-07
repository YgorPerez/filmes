export const SHELL = {
  brand: 'filmes',
  home: 'filmes, início',
  /** The way in, on a public page a visitor reads (#594). */
  signIn: 'Entrar',
  /** The first stop of the Tab key, past the bars (#1060). */
  skip: 'Pular para o conteúdo',
  /** The strip under the bar while pushes keep failing, for an admin
   * (here, not in `operations.copy`, so the shell does not load the
   * Operações copy, #898). */
  pushBanner: (pending: number, failures: number) =>
    `O envio dos dados falhou ${failures} vezes seguidas. ${pending === 1 ? '1 commit' : `${pending} commits`} na fila.`,
  pushBannerLink: 'Ver Operações',
} as const
