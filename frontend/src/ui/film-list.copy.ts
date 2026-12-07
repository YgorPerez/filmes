// The words of the Listas (#596): `/listas`, the editor, the public page
// and the shelf on the Perfil.

const films = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`

export const FILM_LIST = {
  films,
  ranked: 'numerada',
  private: 'privada',
  by: 'Lista de',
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
  lead: 'Filmes em ordem ou não, com uma nota sua em cada um. Uma Lista pública aparece no seu Perfil; a privada só você vê.',
  empty: 'Você ainda não tem nenhuma Lista.',
  emptyHint: 'Crie uma acima com um título.',
  create: {
    title: 'Nova Lista',
    label: 'Título',
    submit: 'Criar Lista',
    lead: 'Ela começa privada: você a deixa pública quando estiver pronta.',
  },
  done: {
    criada: 'Lista criada.',
    salva: 'Lista salva.',
    copiada: 'Lista copiada para as suas. Ela é privada até você mudar.',
    excluida: 'Lista excluída.',
  },
  refusals: {
    titulo: 'A Lista precisa de um título.',
    longo: 'O título vai até 100 letras.',
    muitos: 'Uma Lista vai até 500 filmes.',
    filme: 'Um dos filmes não está no Catálogo.',
    falha: 'Não deu para fazer isso com esta Lista.',
    indisponivel: 'Não deu agora. Tente de novo daqui a pouco.',
  },
  unavailable: 'As Listas não abriram agora. Tente de novo daqui a pouco.',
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
    rankedHint: 'A ordem conta: cada filme leva o número do lugar.',
    visibility: 'Quem vê',
    public: 'Pública',
    publicHint: 'Aparece no seu Perfil para qualquer pessoa.',
    private: 'Privada',
    privateHint: 'Só você vê.',
  },
  films: {
    title: 'Filmes',
    lead: 'Arraste um filme pela alça, ou use as setas, para mudar a ordem.',
    empty: 'Nenhum filme ainda. Busque um abaixo para pôr na Lista.',
    note: (title: string) => `Nota sobre ${title}`,
    noteHint: 'Sua nota sobre o filme, se quiser.',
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
    pick: 'Pôr na Lista',
    pickLabel: (title: string) => `Pôr ${title} na Lista`,
  },
  save: 'Salvar',
  unsaved: 'Há mudanças não salvas.',
  /** Leaving the editor with them (#968). */
  leave: 'Há mudanças não salvas na Lista. Sair sem salvar?',
  see: 'Ver como os outros veem',
  remove: {
    summary: 'Excluir esta Lista',
    lead: 'A Lista sai de vez, também do seu Perfil. As cópias que outras pessoas fizeram ficam.',
    confirm: 'Excluir de vez',
  },
} as const
