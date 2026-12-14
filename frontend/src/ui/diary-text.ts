import type { DiaryNotice, DiaryRefusal } from '#/content/diary-form'
import { weekdayDate } from './dates'
import { ratingText } from './ds/nota'
import type { ReactionAnswer } from '#/content/reaction-form'

// The words of a Resenha folded behind its Spoiler (#1297).

export const SPOILER = {
  show: 'Mostrar spoiler',
  hide: 'Esconder spoiler',
} as const

const entries = (n: number) => (n === 1 ? '1 entrada' : `${n} entradas`)

/** Where her Nota in force came from, in words (#973): a Session's
 * Feedback or Cartaz by its day ("da Sessão de sex, 20 nov"), never the
 * engine's Fonte with a raw id; any other Fonte as it is ("Trakt de
 * Bruno"). */
const ratingSource = (source: string): string => {
  const session = /^(?:Feedback da Sessão|cartaz) (\d{4}-\d{2}-\d{2})/.exec(
    source,
  )
  if (session) return `da Sessão de ${weekdayDate(session[1]!)}`
  if (source === 'diário') return 'do Diário'
  return source
}

export const DIARY = {
  title: 'Diário',
  lead: 'Cada filme que você vê, com o dia, a nota e o que achou. Quem vê o seu Perfil vê as entradas públicas.',
  unavailable: 'Não deu para abrir o Diário.',
  searchLead: 'Procure o filme que você viu para registrar.',
  pick: 'Registrar',
  pickLabel: (title: string) => `Registrar ${title}`,
  /** The form of a new entry, under the film she picked. */
  register: (title: string) => `Registrar ${title}`,
  registerLead: 'Só o filme é obrigatório.',
  otherFilm: 'Outro filme',
  listTitle: 'Suas entradas',
  /** Imports never enter the Diário (#1108): the line under her entries. */
  imported: {
    before: 'Os filmes que você importou (Letterboxd, Trakt, IMDb…) ficam em ',
    link: 'Meu gosto',
    after: '. O Diário é o que você registra aqui.',
  },
  count: entries,
  /** No entry yet: the Diário is hers to write, so a Nota given in a
   * Session's Contar como foi is not in it until she registers the film
   * (#973). */
  empty:
    'Nenhuma entrada ainda. Busque um filme acima para registrar. A Nota que você dá ao contar uma Sessão vai para o seu gosto, não para o Diário.',
  notices: {
    registrado: 'Filme registrado no Diário.',
    editado: 'Entrada salva.',
    apagado: 'Entrada apagada.',
  } satisfies Record<DiaryNotice, string>,
  refusals: {
    pedido:
      'Confira o formulário: a data não pode estar no futuro, a nota vai de 1 a 10 e a Resenha tem até 20.000 letras.',
    alvo: 'Esse filme não está no Catálogo, ou a entrada já foi apagada.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar.',
  } satisfies Record<DiaryRefusal, string>,
  /** The form's fields. */
  watched: 'Quando você viu',
  watchedHint: 'dd/mm/aaaa; em branco é hoje',
  watchedKeepHint: 'dd/mm/aaaa; em branco fica como está',
  /** The day's own field (#923): the same in every browser. */
  watchedFormat: 'dd/mm/aaaa',
  forgot: 'Não lembro',
  noRating: 'sem Nota',
  /** The Nota she already has of the film, which the form starts from. */
  currentRating: (rating: number, source: string) =>
    `Sua Nota atual: ${rating} (${ratingSource(source)}). Ela já vem marcada.`,
  rewatched: 'Já tinha visto antes',
  writeup: 'Resenha',
  writeupHint: 'opcional, até 20.000 letras',
  /** Marked, the Resenha folds behind "Mostrar spoiler" (#1239). */
  spoiler: 'Tem spoiler',
  visibility: 'Quem vê',
  public: 'Público, no seu Perfil',
  private: 'Só você',
  save: 'Registrar',
  saving: 'Salvando…',
  saveEdit: 'Salvar',
  savingEdit: 'Salvando…',
  cancel: 'Cancelar',
  /** Removing, behind its own fold: one more tap is the confirm. */
  remove: 'Apagar esta entrada',
  removeWarning:
    'A entrada sai do Diário, e a Nota e o Já visto dela saem do seu gosto.',
  removeSure: 'Apagar de vez',
  removing: 'Apagando…',
  /** Each entry of the list. */
  edit: 'Editar',
  editLabel: (title: string) => `Editar a entrada de ${title}`,
  /** The row's ⋯ (#1368): Editar and the entry's page wait there. */
  menuLabel: (title: string) => `Mais sobre a entrada de ${title}`,
  /** The public entry's page, with its Curtidas and comments (#602). */
  open: 'Curtidas e comentários',
  openLabel: (title: string) => `Curtidas e comentários de ${title}`,
  editing: (title: string) => `Editar ${title}`,
  seenOn: (date: string) => `visto em ${date}`,
  forgotten: 'dia não lembrado',
  rated: ratingText,
  rewatch: 'revisão',
  privateTag: 'só você',
  showSpoiler: SPOILER.show,
  /** The next page of a long Diário (#895). */
  more: 'Mais entradas',
  loadingMore: 'Carregando…',
  moreFailed: 'Não deu para trazer mais entradas.',
  retry: 'Tentar de novo',
}

// The Como foi page's words (#581): one Presente gives her Nota in one
// tap, often from a notification and without an account. No jargon.

export const QUICK_REACTION = {
  ask: (film: string, name: string) => `Como foi ${film}, ${name}?`,
  lead: 'Toque na sua nota, de 1 a 10.',
  notSeen: 'Não vi',
  rated: (n: number) => `Anotado: ${ratingText(n)}`,
  notSeenDone: 'Anotado: você não viu.',
  change: 'Mudar',
  session: 'Ver a Sessão',
  failed: 'Não deu para anotar agora. Tente de novo daqui a pouco.',
  expired: 'Este link expirou',
  expiredLead:
    'Peça um novo pra quem te mandou, ou dê a nota pela Sessão no filmes.',
  /** The way out of an expired link (#1239): the home, or the login. */
  expiredHome: 'Abrir o filmes',
  noFilm: 'Ainda não sabemos o que vocês viram',
  noFilmLead: 'Volte quando alguém contar como foi a Sessão.',
  /** The way back to the Link da Sessão, while it is open (#939). */
  toLink: 'Ver os filmes da Sessão',
  tell: 'O que vocês viram?',
  tellLead: 'Conte como foi a Sessão, e cada um dá a nota depois.',
  tellLink: 'Contar como foi',
  /** Contar como foi's "copiar link" for each other Presente. */
  share: {
    title: 'Cada um dá a nota',
    lead: 'Mande o link: cada um dá a nota em 1 toque, sem conta.',
    copy: (name: string) => `Copiar link de ${name}`,
    pasted: (name: string) => `Copiado. Agora mande para ${name}.`,
  },
} as const

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const REACTIONS = {
  title: 'Curtidas e comentários',
  hearts: (n: number) => count(n, 'curtida', 'curtidas'),
  heart: 'Curtir',
  hearted: 'Curtiu',
  heartBusy: 'Enviando…',
  signIn: 'Entre para curtir e comentar',
  comments: {
    title: 'Comentários',
    count: (n: number) => count(n, 'comentário', 'comentários'),
    empty: 'Nenhum comentário ainda.',
    more: 'Aqui aparecem só os 50 primeiros comentários.',
    label: 'Seu comentário',
    hint: 'Até 2.000 letras. Quem vê esta página lê o comentário.',
    send: 'Comentar',
    sending: 'Enviando…',
    edited: 'editado',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o comentário de ${name}`,
    editTitle: 'Editar comentário',
    save: 'Salvar',
    saving: 'Salvando…',
    cancel: 'Cancelar',
    remove: 'Apagar',
    removeLabel: (name: string) => `Apagar o comentário de ${name}`,
    removeWarning: 'O comentário sai desta página para todo mundo.',
    removeSure: 'Apagar comentário',
    removing: 'Apagando…',
  },
  hidden: (on: string, reason: string) =>
    `Oculto pela moderação em ${on}${reason ? `: ${reason}` : ''}. Só quem escreveu e os admins veem.`,
  answers: {
    comentado: 'Comentário publicado.',
    editado: 'Comentário salvo.',
    apagado: 'Comentário apagado.',
    pedido: 'O comentário precisa de um texto, de até 2.000 letras.',
    alvo: 'Isso não está mais aqui. Foi apagado, ficou privado ou você não pode mais ver.',
    conta: 'Só quem entrou com a própria Conta curte e comenta.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar.',
  } satisfies Record<ReactionAnswer, string>,
} as const

/** The answers that say something went through. */
export const DONE_ANSWERS: ReadonlySet<ReactionAnswer> =
  new Set<ReactionAnswer>(['comentado', 'editado', 'apagado'])
