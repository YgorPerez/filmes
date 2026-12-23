const films = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`

const n = (count: number) => count.toLocaleString('pt-BR')

export const FILM_LIST = {
  films,
  ranked: 'numerada',
  private: 'privada',
  /** The way back names where it goes, her Perfil (#1372). */
  back: (name: string | null) =>
    name === null ? 'Seu Perfil' : `Perfil de ${name}`,
  empty: 'Nenhum filme nesta Lista ainda.',
  emptyHint: 'Os filmes aparecem aqui quando entrarem na Lista.',
  position: (n: number) => `${n}º`,
  clone: 'Copiar para mim',
  cloneLead: 'A cópia é privada e fica nas suas Listas, para você mudar.',
  edit: 'Editar esta Lista',
  shelf: {
    title: 'Listas',
    empty: 'Nenhuma Lista pública ainda.',
    mine: 'Suas Listas',
  },
} as const

export const MY_LISTS_COPY = {
  title: 'Suas Listas',
  lead: 'Filmes em ordem ou não, com um comentário seu em cada um. Uma Lista pública aparece no seu Perfil; a privada só você vê.',
  empty: 'Você ainda não tem nenhuma Lista.',
  emptyHint: 'Crie uma acima com um título.',
  create: {
    title: 'Nova Lista',
    label: 'Título',
    submit: 'Criar Lista',
    lead: 'Ela começa privada. Deixe pública quando estiver pronta.',
  },
  done: {
    criada: 'Lista criada.',
    salva: 'Lista salva.',
    copiada: 'Lista copiada. A cópia é privada até você mudar.',
    excluida: 'Lista excluída.',
  },
  refusals: {
    titulo: 'A Lista precisa de um título.',
    longo: 'O título vai até 100 letras.',
    muitos: 'Uma Lista vai até 500 filmes.',
    filme: 'Um dos filmes não está no Catálogo.',
    falha: 'Não deu para fazer isso com esta Lista.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  },
  unavailable:
    'Não deu para abrir as Listas agora. Tente de novo daqui a pouco.',
} as const

export const LIST_EDITOR = {
  back: 'Suas Listas',
  title: 'Editar Lista',
  about: 'Sobre a Lista',
  fields: {
    title: 'Título',
    description: 'Descrição',
    descriptionHint: 'Opcional.',
    ranked: 'Numerada',
    rankedHint: 'Cada filme leva o número do lugar.',
    visibility: 'Quem vê',
    public: 'Pública',
    publicHint: 'Aparece no seu Perfil para qualquer pessoa.',
    private: 'Privada',
    privateHint: 'Só você vê.',
  },
  films: {
    title: 'Filmes',
    lead: 'Arraste pela alça ou use as setas para mudar a ordem.',
    empty: 'Nenhum filme ainda. Busque um abaixo para pôr na Lista.',
    note: (title: string) => `Comentário sobre ${title}`,
    noteHint: 'Opcional.',
    /** An empty note, folded (#1044); "comentário", since a Nota is the
     * 1-to-10 (#1239). */
    addNote: '+ comentário',
    addNoteLabel: (title: string) => `Escrever um comentário sobre ${title}`,
    up: (title: string) => `Subir ${title}`,
    down: (title: string) => `Descer ${title}`,
    remove: (title: string) => `Tirar ${title}`,
    removeText: 'Tirar',
    moved: (title: string, place: number, total: number) =>
      `${title} no ${place}º lugar de ${total}.`,
    added: (title: string) => `${title} entrou no fim da Lista.`,
    already: (title: string) => `${title} já está na Lista.`,
    removed: (title: string) => `${title} saiu da Lista.`,
  },
  add: {
    title: 'Pôr filmes',
    label: 'Filme para a Lista',
  },
  save: 'Salvar',
  unsaved: 'Há mudanças não salvas.',
  /** Leaving the editor with them (#968). */
  /** Leaving with changes not saved, in the room's sheet (#1044). */
  leave: {
    title: 'Sair sem salvar?',
    description: 'As mudanças da Lista que você não salvou se perdem.',
    stay: 'Continuar editando',
    leave: 'Sair sem salvar',
  },
  see: 'Ver como os outros veem',
  remove: {
    summary: 'Excluir esta Lista',
    lead: 'A Lista sai de vez, também do seu Perfil. As cópias que outras pessoas fizeram ficam.',
    confirm: 'Excluir de vez',
  },
} as const

export const FILM_SOCIAL = {
  lists: {
    title: (count: number) =>
      `Em ${n(count)} ${count === 1 ? 'Lista' : 'Listas'}`,
    by: (name: string) => `de ${name}`,
    all: (count: number) => `Ver as ${n(count)} Listas`,
  },
  favorites: {
    title: 'Nos Favoritos de',
    tabs: { friends: 'Amigos', everyone: 'Todos' },
    /** "esta série" on a Série de TV's page. */
    noFriends: (kind: 'film' | 'show' = 'film') =>
      `Ninguém que você segue tem ${kind === 'show' ? 'esta série' : 'este filme'} nos Favoritos.`,
    more: (count: number) =>
      `e mais ${n(count)} ${count === 1 ? 'pessoa' : 'pessoas'}`,
  },
  page: {
    title: (film: string) => `Listas com ${film}`,
    total: (count: number) =>
      `${n(count)} ${count === 1 ? 'Lista pública' : 'Listas públicas'}`,
    empty: 'Nenhuma Lista pública tem este título.',
    emptyHint: 'Quando alguém o puser numa Lista pública, ela aparece aqui.',
    previous: 'Página anterior',
    next: 'Próxima página',
    pages: 'Páginas',
  },
} as const
