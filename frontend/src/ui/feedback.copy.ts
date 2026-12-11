import type { FeedbackRefusal } from '#/content/feedback-form'
import { ratingText } from './ds/nota'

export const FEEDBACK = {
  /** The way back names where it goes (#1358): the Sessão. */
  back: 'Sessão',
  unavailable: 'Não deu para abrir a Sessão. O erro ficou registrado.',

  form: {
    title: 'Contar como foi',
    unknown: 'Não encontrei essa Sessão.',
    unknownLead: 'O endereço pode estar errado, ou a Sessão é de outro Dono.',
    /** The Session was told already (#272): what they saw, and the way to
     * it. */
    told: (title: string | null) =>
      title === null
        ? 'Esta Sessão já foi contada: não viram nada da prateleira.'
        : `Esta Sessão já foi contada: viram ${title}.`,
    /** The film they saw is not in the Catálogo (#1034). */
    toldOutside: 'Esta Sessão já foi contada: viram um filme fora do Catálogo.',
    toSession: 'Ver a Sessão',
    /** A Dono who was there corrects a told Session (#344). */
    correct: 'Corrigir o que contei',
    correctTitle: 'Corrigir o que contei',
    correctLead:
      'Mude o que precisar e grave. No Trakt, só muda o que você mudou.',
    correctSubmit: 'Gravar a correção',
    toList: 'Ver Sessões',
    label: 'Contar como foi',
    /** Said to one when the Session had one Presente (#272). */
    film: (alone: boolean) =>
      alone ? 'O que você viu?' : 'O que vocês viram?',
    other: 'Outro filme',
    /** The films that left the shelf in a redo (#272), under one folded
     * line (#1036, #1452). */
    earlierFolded: (n: number) => `Também passaram pela prateleira (${n})`,
    /** The stars the Cartaz gave a film. */
    stars: (n: number) => `${n} de 5 ★`,
    search: 'Título ou ID do IMDb',
    nothing: (alone: boolean) => (alone ? 'Não vi nada' : 'Não vimos nada'),
    reactions: (alone: boolean) =>
      alone ? 'O que você achou?' : 'O que cada um achou?',
    /** Alone, nothing about the others (#346). */
    reactionsLead: (alone: boolean) =>
      alone
        ? 'A nota vai de 1 a 10, como a do Já vi. Sem reação, o filme fica só como Já visto.'
        : 'A nota vai de 1 a 10, como a do Já vi. Para os outros, a nota ou só se gostou. Sem reação, o filme fica só como Já visto.',
    /** The Dono who looks, in her row, as the Cartaz says her (#346). */
    you: 'Você',
    ownRatingLabel: 'Sua nota, de 1 a 10',
    ownComment: 'Seu comentário',
    reaction: 'Reação',
    none: 'sem reação',
    noRating: 'sem nota',
    /** Folds the Relato under the Nota: one scale per row (#1074). */
    noRatingKnown: 'não sei a nota',
    ratings: 'Nota',
    /** Her own Nota from Como foi, kept as hers (#1074). */
    theirOwn: (name: string, rating: number) =>
      `${name} deu ${ratingText(rating)} pelo Como foi.`,
    /** Another film chosen over a Feedback Como foi wrote (#1452): only
     * the form counts (#1074), so her Nota goes. `film` is the film she
     * rated, when the shelf has it; `chosen`, what the form records. */
    dropsTheirOwn: (
      name: string,
      rating: number,
      film: string | null,
      chosen: string,
    ) =>
      `${name} deu ${ratingText(rating)}${film ? ` a ${film}` : ''} pelo Como foi; gravar com ${chosen} apaga essa nota.`,
    /** What the form records when no title is at hand: "outro filme". */
    anotherFilm: 'outro filme',
    ratingLabel: (name: string) => `Nota de ${name}, de 1 a 10`,
    reports: 'Relato',
    rating: (value: string) => `Nota ${value}`,
    comment: 'Comentário',
    openComment: 'comentar',
    submit: 'Gravar e fechar a Sessão',
    submitting: 'Salvando…',
    /** Under Gravar while no film is marked (#1358): it stays off. */
    pickFirst: (alone: boolean) =>
      alone
        ? 'Escolha o que você viu, ou “Não vi nada”, para gravar.'
        : 'Escolha o que vocês viram, ou “Não vimos nada”, para gravar.',
    /** The bar's button asks before it records (#936). */
    confirm: 'Gravar e fechar a Sessão?',
    confirmLead:
      'Depois de gravar, a Sessão fecha. Se algo sair errado, “Corrigir o que contei” troca o que foi gravado.',
    confirmSubmit: 'Sim, gravar e fechar',
    confirmCorrect: 'Gravar a correção?',
    confirmCorrectLead: 'O que estava gravado dá lugar ao que está aqui.',
    confirmCorrectSubmit: 'Sim, gravar a correção',
    confirmBack: 'Voltar ao formulário',
  },

  /** A Sessão of séries (#523): what the Contar says of a show and its
   * episodes where it says film. */
  show: {
    other: 'Outra série',
    episode: (alone: boolean) =>
      alone ? 'Até qual episódio você viu?' : 'Até qual episódio vocês viram?',
    episodeLead: (alone: boolean) =>
      alone
        ? 'Fica visto do primeiro episódio que você ainda não tinha visto até este.'
        : 'Fica visto, para cada um, do primeiro episódio que nem todos tinham visto até este.',
    episodeLabel: 'Último episódio visto',
    episodeOption: (code: string | null, title: string) =>
      code === null ? title : `${code} · ${title}`,
    reactionsLead: (alone: boolean) =>
      alone
        ? 'A nota, de 1 a 10, vai para o último episódio. Sem reação, os episódios ficam só como vistos.'
        : 'A nota, de 1 a 10, vai para o último episódio. Para os outros, a nota ou só se gostou. Sem reação, os episódios ficam só como vistos.',
    refusals: {
      filme:
        'Escolha a série que vocês viram, outra série ou “não vimos nada”.',
      desconhecido:
        'Nenhuma série do Catálogo tem esse título. Confira o nome ou use o ID do IMDb (tt…).',
      ambiguo:
        'Mais de uma série tem esse título. Ponha o ano entre parênteses ou use o ID do IMDb (tt…).',
    } satisfies Partial<Record<FeedbackRefusal, string>>,
  },

  satisfaction: {
    title: 'Satisfação',
    lead: 'Quem gostou menos dos últimos filmes pesa mais na próxima Sessão do grupo.',
    empty: 'Ninguém deste grupo está atrás dos outros agora.',
  },

  refusals: {
    filme: 'Escolha o filme que vocês viram, outro filme ou “não vimos nada”.',
    comentario:
      'O comentário vai junto da Nota ou do Relato. Dê uma reação a quem comentou.',
    nada: 'Tire as Notas e os Relatos para gravar “Não vimos nada”.',
    desconhecido:
      'Nenhum filme do Catálogo tem esse título. Confira o nome ou use o ID do IMDb (tt…).',
    ambiguo:
      'Mais de um filme tem esse título. Ponha o ano entre parênteses ou use o ID do IMDb (tt…).',
    pedido: 'Um valor do formulário não vale. Confira e grave de novo.',
    fechada: 'Esta Sessão já está fechada.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<FeedbackRefusal, string>,
} as const
