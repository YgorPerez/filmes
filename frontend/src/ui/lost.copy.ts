export const LOST = {
  brand: 'filmes',
  home: 'filmes, início',
  notFound: {
    title: 'Essa fita não está na prateleira',
    lead: 'O endereço pode ter mudado, ou o link veio cortado.',
    home: 'Ir para o início',
    sessions: 'Ver Sessões',
  },
  /** Logged out: no Sessão to have lost, and Entrar is the way in. */
  notFoundAlone: {
    lead: 'O endereço pode ter mudado, ou veio cortado.',
    signIn: 'Entrar',
    /** The guest who came for a Sessão (#1037). */
    joinCode: 'Tenho um código de Sessão',
  },
  sessionNotFound: {
    title: 'Essa Sessão não está na prateleira',
    lead: 'Ela pode ter sido excluída, ou o endereço veio cortado. As outras continuam em Sessões.',
    home: 'Ir para o início',
    sessions: 'Ver todas as Sessões',
  },
  /** A Casa the Dono is not in looks the same as one that does not exist
   * (#485): the page never says which. */
  householdNotFound: {
    title: 'Essa Casa não está na prateleira',
    lead: 'Ela pode ter sido excluída, você pode não estar nela, ou o endereço veio cortado.',
    home: 'Ir para o início',
    sessions: 'Ver as Casas',
  },
  error: {
    title: 'A fita enroscou',
    lead: 'Esta página não abriu. O erro ficou registrado. Tente de novo, ou volte ao início.',
    retry: 'Tentar de novo',
    home: 'Ir para o início',
  },
} as const
