// The words of the tab landings (#987): what lives under each tab, one
// line each.

export const TAB_LANDINGS = {
  today: {
    title: 'Mais em Hoje',
    sessions: { label: 'Sessões', hint: 'Todas, abertas e contadas' },
    toTell: { label: 'Para contar', hint: 'Sessões que esperam o Como foi' },
  },
  explore: {
    title: 'Explorar',
    places: 'Onde procurar',
    gallery: {
      label: 'Galeria',
      hint: 'O Catálogo inteiro, com filtros e destaques',
    },
    releases: { label: 'Lançamentos', hint: 'Nos cinemas e chegando' },
    arrivals: {
      label: 'Chegou',
      hint: 'O que chegou aos serviços da Casa',
    },
    rate: { label: 'Avaliar pela Galeria', hint: 'Dar notas pelas capas' },
    /** The Galeria's editorial shelves (#658), as places. Not
     * "Prateleiras": that word is her own rows on the home (#1042). */
    shelves: 'Destaques da Galeria',
    topRated: 'As maiores notas do IMDb',
  },
  friends: {
    title: 'Amigos',
    /** The row of Amigos' other places, over the Feed (#1456). */
    places: 'Mais em Amigos',
    feed: 'Feed',
    following: 'Seguindo',
    followers: 'Seguidores',
    people: 'Pessoas',
    blocked: 'Bloqueados',
  },
  you: {
    signedInAs: 'Entrou com',
    taste: 'Seu gosto',
    /** The one door to her Notas, imports, Vetos and Programas (#1456):
     * Meu gosto holds Dar notas and Importar. */
    myTaste: {
      label: 'Meu gosto',
      hint: 'Notas, Importar, Vetos, Programas',
    },
    record: 'Seu registro',
    diary: { label: 'Diário', hint: 'Os filmes que você viu, dia a dia' },
    lists: { label: 'Listas', hint: 'Suas listas de filmes' },
    stats: { label: 'Estatísticas', hint: 'Seus números e a Retrospectiva' },
    profile: { label: 'Seu Perfil', hint: 'O que os outros veem' },
    households: { label: 'Casas', hint: 'Quem mora junto e o que tem' },
    settings: 'Conta e aparelhos',
    data: {
      label: 'Dados',
      hint: 'Stremio, baixar e restaurar seus dados',
    },
    notifications: { label: 'Avisos', hint: 'Lembretes neste aparelho' },
    account: { label: 'Conta', hint: 'Nome, Perfil público, excluir a conta' },
    operations: { label: 'Operações', hint: 'Só para admin' },
    pushFailing: 'envio falhando',
    logout: 'Sair',
  },
} as const

/** The way back from a screen under Você to its landing (#994). */
export const YOU_BACK = { href: '/voce', label: 'Você' } as const

/** The way back from a screen under Explorar to its landing (#992). */
export const BACK_TO_EXPLORE = {
  href: '/explorar',
  label: TAB_LANDINGS.explore.title,
} as const
