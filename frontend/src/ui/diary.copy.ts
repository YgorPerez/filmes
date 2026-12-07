import type { DiaryNotice, DiaryRefusal } from '#/content/diary-form'
import { weekdayDate } from './dates'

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
  back: 'Meu gosto',
  title: 'Diário',
  lead: 'Cada filme que você vê, com o dia, a nota e o que achou. Quem vê o seu Perfil vê as entradas públicas.',
  unavailable:
    'Não deu para abrir o Diário: o site está com um problema, e ele ficou registrado no log do servidor.',
  searchLead: 'Procure o filme que você viu para registrar.',
  pick: 'Registrar',
  pickLabel: (title: string) => `Registrar ${title}`,
  /** The form of a new entry, under the film she picked. */
  register: (title: string) => `Registrar ${title}`,
  registerLead:
    'Só o filme é obrigatório: o resto você completa quando quiser.',
  otherFilm: 'Outro filme',
  listTitle: 'Suas entradas',
  count: entries,
  /** No entry yet: the Diário is hers to write, so a Nota given in a
   * Session's Contar como foi is not in it until she registers the film
   * (#973). */
  empty:
    'Nenhuma entrada ainda. A nota que você dá ao contar uma Sessão fica no seu gosto, não aqui: busque o filme acima para registrá-lo no Diário.',
  notices: {
    registrado: 'Filme registrado no Diário.',
    editado: 'Entrada salva.',
    apagado: 'Entrada apagada.',
  } satisfies Record<DiaryNotice, string>,
  refusals: {
    pedido:
      'Algo no formulário não valeu: a data não pode estar no futuro, a nota vai de 1 a 10 e a Resenha tem até 20.000 letras.',
    alvo: 'Esse filme não está no Catálogo, ou a entrada já foi apagada.',
    indisponivel: 'Não deu para gravar agora. Tente de novo mais tarde.',
    falha:
      'O site está com um problema, e ele ficou registrado no log do servidor. Tentar de novo não resolve.',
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
    `Sua Nota atual: ${rating} (${ratingSource(source)}). Ela já vem marcada; mude se quiser.`,
  rewatched: 'Já tinha visto antes',
  writeup: 'Resenha',
  writeupHint: 'opcional, até 20.000 letras',
  spoiler: 'A Resenha tem spoiler',
  visibility: 'Quem vê',
  public: 'Público, no seu Perfil',
  private: 'Só você',
  save: 'Registrar',
  saving: 'Registrando…',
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
  /** The public entry's page, with its Curtidas and comments (#602). */
  open: 'Curtidas e comentários',
  openLabel: (title: string) => `Curtidas e comentários de ${title}`,
  editing: (title: string) => `Editar ${title}`,
  seenOn: (date: string) => `visto em ${date}`,
  forgotten: 'dia não lembrado',
  rated: (n: number) => `nota ${n}`,
  rewatch: 'revisão',
  privateTag: 'só você',
  showSpoiler: 'Mostrar spoiler',
  /** The next page of a long Diário (#895). */
  more: 'Mais entradas',
  loadingMore: 'Carregando mais entradas…',
  moreFailed: 'Não deu para trazer mais entradas.',
  retry: 'Tentar de novo',
}
