import { FEED_ITEM } from '@filmes/finder/feed-words'
import { SPOILER } from './social-labels'

// The words of the watch under her Nota on the film page (#1742).

export const FILM_WATCH = {
  title: 'Quando você viu e o que achou',
  day: 'Quando você viu',
  dayHint: 'dd/mm/aaaa; em branco é hoje',
  dayFormat: 'dd/mm/aaaa',
  forgot: 'Não lembro',
  rewatch: 'Já tinha visto antes',
  text: 'O que achou',
  textHint: 'opcional, até 20.000 letras',
  spoiler: 'Tem spoiler',
  onlyMe: 'Só eu',
  onlyMeHint:
    'Marcado, só você vê esta vez no seu Histórico; sem marcar, ela aparece no seu Perfil.',
  save: 'Salvar',
  saving: 'Salvando…',
} as const

// The words of the Histórico (#1743, map #1740): `/historico` and the Perfil's section.

const watches = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'vez' : 'vezes'}`

/** Where each import comes from, by its source kind. */
const IMPORTS = FEED_ITEM.sources

export const WATCH_HISTORY = {
  title: 'Histórico',
  lead: 'Cada vez que você viu um filme, de onde quer que tenha vindo: as notas daqui, as Sessões e o que você importou.',
  /** How to add one: a Nota on the film's page. */
  register: 'Para registrar um filme, dê a nota na página dele.',
  search: 'Buscar um filme',
  count: watches,
  empty: {
    title: 'Nada no Histórico ainda',
    body: 'Dê nota a um filme que você viu, ou traga seu histórico do Letterboxd ou do Trakt.',
  },
  /** The Perfil's section. */
  section: {
    title: 'Histórico',
    /** On her own Perfil with the switch off. */
    off: 'Só você vê seu Histórico. Mude em Perfil público.',
  },
  forgotten: 'não lembra quando',
  on: (date: string) => date,
  source: (kind: string) => {
    if (kind === 'app') return 'no Finder'
    if (kind === 'session') return 'numa Sessão'
    const name = IMPORTS[kind]
    return name === undefined ? 'de um import' : `pelo ${name}`
  },
  rewatch: 'revisto',
  onlyYou: 'só você',
  hidden: 'oculto',
  spoiler: SPOILER.show,
  /** An import's watch, on her own Histórico. */
  readOnly: (kind: string) => {
    const name = IMPORTS[kind]
    return name === undefined
      ? 'Veio de um import: mude lá.'
      : `Veio do ${name}: mude lá.`
  },
  edit: {
    open: 'Editar',
    title: (film: string) => `Editar ${film}`,
    day: FILM_WATCH.day,
    dayHint: 'dd/mm/aaaa; em branco fica como está',
    dayFormat: FILM_WATCH.dayFormat,
    forgot: FILM_WATCH.forgot,
    rating: 'Sua nota',
    noRating: 'Sem nota',
    rewatch: FILM_WATCH.rewatch,
    text: FILM_WATCH.text,
    textHint: FILM_WATCH.textHint,
    spoiler: FILM_WATCH.spoiler,
    onlyMe: FILM_WATCH.onlyMe,
    onlyMeHint:
      'Marcado, só você vê esta vez; sem marcar, ela aparece no seu Perfil.',
    /** A Sessão's watch (map #1740). */
    sessionHint:
      'Marcado, só você vê esta Sessão no seu Histórico, e seu nome sai do "com quem" dos outros.',
    /** A watch her connected Trakt gave (#1745). */
    traktHint: 'O dia e a nota mudam também no seu Trakt.',
    save: FILM_WATCH.save,
    saving: FILM_WATCH.saving,
  },
  remove: {
    open: 'Apagar',
    confirm: 'Apagar esta vez do Histórico? A nota dela sai junto.',
    confirmTrakt:
      'Apagar esta vez do Histórico e do seu Trakt? A nota dela sai junto.',
    button: 'Sim, apagar',
    pending: 'Apagando…',
  },
  notices: {
    editado: 'Pronto: mudou.',
    apagado: 'Apagado do Histórico.',
  },
  /** The change stayed here but did not reach Trakt (#1745). */
  warnings: {
    trakt:
      'A mudança ficou no Finder, mas não chegou ao Trakt. Ela continua valendo aqui.',
    reconectar:
      'A mudança ficou no Finder, mas o Trakt recusou a conexão. Reconecte o Trakt em Importar para voltar a enviar.',
  },
  refusals: {
    pedido: 'Confira o dia: ele precisa existir e não pode ser depois de hoje.',
    alvo: 'Essa vez não está mais no seu Histórico.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Algo deu errado do nosso lado. Tente de novo mais tarde.',
  },
  pages: {
    more: 'Mais do Histórico',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais do Histórico.',
    retry: 'Tentar de novo',
  },
} as const
