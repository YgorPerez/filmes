import { MONTHS } from './dates'
import {
  type PersonCreateRefusal,
  reportSource,
  type PersonNotice,
  type PersonRefusal,
} from '#/content/person-action'
import type { PeopleRefusal } from '#/content/gallery-search'
import { ratingFromFive } from './ds/nota'
import { buttonClass } from './ds/button-class'

// Where an Evidência, a Nota or a Declarado came from, in her words
// (#1044): the person page's and the film page's (#1087) "Fonte".

const SESSION_SOURCE =
  /^(?:cartaz|Sessão|Feedback da Sessão) (\d{4})-(\d{2})-(\d{2})[^,]*/

/** A Cartaz, a Sessão or its Feedback by its day ("Sessão de 23 nov"),
 * not its id, and the rest as it is: the Cartaz's lines keep
 * ", repassado por você" (#1088). */
export function sessionSourceText(source: string): string {
  return source.replace(
    SESSION_SOURCE,
    (_, _year: string, month: string, day: string) =>
      `Sessão de ${Number(day)} ${MONTHS[Number(month) - 1] ?? month}`,
  )
}

/** The source in her words, or null when it says nothing: a Cartaz, a
 * Sessão or its Feedback by its day ("Sessão de 23 nov"), not its id; the
 * form's own "conversa com o Dono" left out; "repassado pelo Dono" dropped
 * from the source it trails: on her own page the line is about her, and
 * the Dono who relayed it was never her (her own reaction is not relayed). */
export function sourceText(source: string | null): string | null {
  if (source === null || source === 'conversa com o Dono') return null
  const session = SESSION_SOURCE.exec(source)
  if (session) return sessionSourceText(session[0])
  return source.replace(/, repassad[oa] pel[oa] Dono$/, '')
}

/** An import of hers, as the engine names it ("Letterboxd de Ana"). */
const OWN_IMPORT =
  /^(RSS do Letterboxd|Letterboxd|Trakt|IMDb|Simkl|TV Time|Netflix) de .+$/

const OWN_SERVICE: Readonly<Record<string, string>> = {
  'RSS do Letterboxd': 'RSS do seu Letterboxd',
  Netflix: 'sua Netflix',
}

/** The source of a line about her, on her own page (#1422): her own
 * import is "seu Letterboxd", never her name ("Letterboxd de Ana"). */
export function ownSourceText(source: string | null): string | null {
  const text = sourceText(source)
  if (text === null) return null
  const own = OWN_IMPORT.exec(text)
  if (!own) return text
  const service = own[1]!
  return OWN_SERVICE[service] ?? `seu ${service}`
}

export const PEOPLE = {
  title: 'Pessoas',
  lead: 'Quem assiste com você e o que o filmes sabe de cada gosto.',
  myTaste: 'Meu gosto',
  /** The way to the Casas (#487). */
  households: 'Ver as Casas',
  owner: 'Dono',
  aliases: (aliases: readonly string[]) => `também ${aliases.join(', ')}`,
  empty: 'Nenhuma Pessoa ainda. Acrescente quem assiste com você.',
  unavailable: 'Não deu para abrir as Pessoas. O erro ficou registrado.',
  gone: {
    pessoa: 'Essa Pessoa não existe mais.',
    baixar: 'Não deu para baixar o CSV: essa Pessoa não existe mais.',
  } satisfies Record<PeopleRefusal, string>,
  removed: 'Pessoa tirada.',
  ratings: (n: number) =>
    n === 1 ? '1 Nota' : `${n.toLocaleString('pt-BR')} Notas`,
  vetoes: (n: number) => (n === 1 ? '1 Veto' : `${n} Vetos`),
  unknown: 'falta conhecer',
  /** A child's row (#1222): the age every Sessão with her limits to. */
  child: (age: number) =>
    age === 0
      ? 'criança, menos de 1 ano'
      : `criança, ${age} ${age === 1 ? 'ano' : 'anos'}`,
  create: {
    title: 'Acrescentar Pessoa',
    name: 'Nome',
    aliases: 'Apelidos',
    /** The example in the hint, not a placeholder: one reads as typed. */
    aliasesHint: 'opcional, separados por vírgula; ex.: Lu, Luana',
    owner: 'É Dono: entra no site e no conector',
    email: 'E-mail do Google',
    emailHint: 'o e-mail com que entra',
    /** Only for who is no Dono (#1222). */
    birthYear: 'Ano em que nasceu, se for criança',
    birthYearHint:
      'Opcional, com 4 algarismos, como 2017. Toda Sessão com ela só traz filmes da idade dela.',
    testUsers:
      'Enquanto o login do Google estiver em teste, ponha o e-mail do Dono novo em Test users no Google Cloud, ou o primeiro login falha.',
    submit: 'Acrescentar',
    submitting: 'Acrescentando…',
    refusals: {
      nome: 'Esse nome não dá um nome de arquivo válido. Use letras, números ou espaços.',
      reservado: '"dono" é uma palavra do filmes. Escolha outro nome.',
      existe: 'Já existe uma Pessoa com esse nome.',
      'nome-usado':
        'Esse nome ou um desses apelidos já é de outra Pessoa. Escolha outro.',
      email: 'Um Dono precisa de um e-mail do Google válido para entrar.',
      'email-usado': 'Esse e-mail já é de outra Pessoa.',
      nascimento:
        'Esse ano não dá idade de criança. Use 4 algarismos, de 18 anos atrás até este ano.',
      'limite-pessoas':
        'Sua conta já cuida do máximo de Pessoas. Tire uma antes de criar outra.',
      indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
      falha: 'Não deu para criar a Pessoa. O erro ficou registrado.',
    } satisfies Record<PersonCreateRefusal, string>,
  },
} as const

type Reaction = 'love' | 'like' | 'dislike' | 'hate'

/** "do gênero Drama e da direção de Helena Prado": what the Notas say she
 * likes, each part with its label (#274). */
const likedParts = (genres: readonly string[], directors: readonly string[]) =>
  [
    genres.length > 0 &&
      `${genres.length === 1 ? 'do gênero' : 'dos gêneros'} ${listed(genres)}`,
    directors.length > 0 && `da direção de ${listed(directors)}`,
  ]
    .filter((part) => part !== false)
    .join(' e ')

const escapeRegExp = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const PERSON = {
  /** A long list's fold, under its first five (#1230, #1364). */
  seeAll: (n: number) => `Ver todos (${n.toLocaleString('pt-BR')})`,
  back: 'Pessoas',
  myTaste: 'Meu gosto',
  /** The pages Você's Dados and Conta open (#1419), named as the rows. */
  myDataPage: 'Dados',
  accountPage: 'Conta',
  /** Meu gosto's line under the h1: the name the Sessões give her. */
  ownName: (name: string, aliases: readonly string[]) => {
    const others = namesOnly(aliases)
    return others.length === 0
      ? `Seu nome nas Sessões: ${name}`
      : `Seu nome nas Sessões: ${name} (também ${others.join(', ')})`
  },
  glance: {
    title: 'Seu gosto em uma olhada',
    /** At zero, no count and no countdown: the next step already says to
     * give Notas (#274). */
    notes: (n: number) =>
      n === 0
        ? 'Nenhuma Nota ainda'
        : n === 1
          ? '1 Nota'
          : `${n.toLocaleString('pt-BR')} Notas`,
    toGoal: (n: number, goal: number) => `faltam ${goal - n} para ${goal}`,
    /** The genres and directors of the films she liked, each part with
     * its label (#274). */
    likes: (genres: readonly string[], directors: readonly string[]) =>
      `Pelas suas Notas, você gosta ${likedParts(genres, directors)}.`,
    /** The next step, a button as on another Pessoa's page (#273). */
    steps: {
      rate: 'Dar notas a filmes que você viu',
      connector: 'Ligar o conector no Claude',
      questions: 'Responder as perguntas abertas',
      queue: (n: number) =>
        n === 1
          ? 'Resolver 1 filme da importação'
          : `Resolver ${n.toLocaleString('pt-BR')} filmes da importação`,
      ask: 'Pedir um filme para hoje',
    },
  },
  /** Another Pessoa's page under her name (#273): how much the filmes knows
   * of her, and the one thing to do next. */
  summary: {
    notes: (n: number) =>
      n === 1 ? '1 Nota' : `${n.toLocaleString('pt-BR')} Notas`,
    vetoes: (n: number) => (n === 1 ? '1 Veto' : `${n} Vetos`),
    questions: (n: number) =>
      n === 1 ? '1 pergunta aberta' : `${n} perguntas abertas`,
    sessions: (n: number) => (n === 1 ? '1 Sessão' : `${n} Sessões`),
    unknown: 'falta conhecer',
    /** A child's age (#1222), as the Pessoas list says it. */
    child: (age: number) =>
      age === 0
        ? 'criança, menos de 1 ano'
        : `criança, ${age} ${age === 1 ? 'ano' : 'anos'}`,
    /** What her Notas say she likes (#273): her genres and directors,
     * each with its role, as Meu gosto says them: a bare name could read
     * as a Pessoa of the house. */
    likes: (
      name: string,
      genres: readonly string[],
      directors: readonly string[],
    ) => `Pelas Notas, ${name} gosta ${likedParts(genres, directors)}.`,
    /** Without genres to say, the films of her highest Notas. */
    liked: (name: string, titles: readonly string[]) =>
      `${name} deu nota alta a ${listed(titles)}.`,
    next: 'Próximo passo',
    /** The next step, a button: short, it is in capitals (#273). */
    steps: {
      import: (name: string) => `Trazer o histórico de ${name}`,
      rate: (name: string) => `Avaliar o que ${name} já viu`,
      veto: (name: string) => `Dizer o que ${name} não vê`,
      ask: (name: string) => `Pedir um filme com ${name}`,
    },
  },
  /** The fold of what fine-tunes her taste: Declarados, Relatos,
   * Acesso. */
  refine: (titles: readonly string[]) => listed(titles),
  sessions: {
    title: (name: string) => `Sessões com ${name}`,
    /** Her Satisfação in words: the mean of her reactions, 0 to 1. */
    satisfaction: (name: string, value: number, n: number) => {
      const how =
        value >= 0.75
          ? 'gostou'
          : value >= 0.5
            ? 'achou mais ou menos'
            : 'não gostou muito'
      return n === 1
        ? `Na última Sessão em que disse o que achou, ${name} ${how}.`
        : `Nas últimas ${n} Sessões em que disse o que achou, ${name} ${how}, em média.`
    },
    noReaction: (name: string) =>
      `${name} ainda não disse o que achou de nenhuma.`,
    /** Her reaction to one Session's film, in words. */
    reaction: (value: number | null) =>
      value === null
        ? 'sem reação'
        : value >= 0.75
          ? 'gostou'
          : value >= 0.45
            ? 'mais ou menos'
            : 'não gostou',
    nothingChosen: 'sem filme escolhido',
    /** The chosen film the Catálogo does not have (#1034). */
    outsideCatalog: 'um filme fora do Catálogo',
  },
  removePerson: {
    title: 'Tirar Pessoa',
    lead: (name: string) =>
      `Para quem entrou por engano: o arquivo de ${name} sai.`,
    open: (name: string) => `Tirar ${name}`,
    warning: (name: string) =>
      `${name} sai das Pessoas, com os Vetos, os Declarados e as Notas dadas aqui. Não dá para desfazer.`,
    confirm: (name: string) => `Tirar ${name} de vez`,
    busy: 'Tirando…',
    owner: (name: string) => `${name} entra no site. Tire o acesso primeiro.`,
    sessions: (name: string, n: number) =>
      `${name} está em ${n === 1 ? '1 Sessão' : `${n} Sessões`}. O arquivo fica, para elas continuarem lendo o gosto.`,
    imported: (name: string) =>
      `${name} tem histórico importado. Tire as importações primeiro.`,
  },
  notes: {
    title: 'Notas',
    /** A Pessoa she keeps, below the ruler's minimum (#571). */
    ratingMode: (name: string) => `Avaliar o que ${name} já viu`,
    /** How far the Nota prevista misses, said as a person would (#1364):
     * `name` null on Meu gosto, where it speaks to her. `films` are the
     * Notas her taste neighbours, chosen without each one, could predict:
     * fewer than her count when no neighbour rated a film (#1420). */
    predictionError: (error: number, films: number, name: string | null) => {
      const rounded = Math.round(error * 10) / 10
      const points = rounded < 2 ? 'ponto' : 'pontos'
      const whose = name === null ? '' : ` de ${name}`
      const these =
        films === 1
          ? `Na 1 nota${whose}`
          : `Nas ${films.toLocaleString('pt-BR')} notas${whose}`
      return `${these} que deu para testar, a previsão errou ${rounded.toLocaleString('pt-BR')} ${points} em média.`
    },
    rate: 'Dar notas',
    /** Her Diário (#593), beside Dar notas. */
    diary: 'Diário',
    // The page's own title (#274, #1301): each app's card brings in and
    // takes away.
    import: 'Importar e exportar',
    /** Her Estatísticas page (#620). */
    stats: 'Estatísticas',
    /** Each Nota of the list: change it on Dar notas, or take it out. */
    change: 'Mudar',
    changeLabel: (title: string) => `Mudar a Nota de ${title}`,
    removeWhat: (title: string) => `a Nota de ${title}`,
    /** Her Trakt connection, under the buttons (#274). */
    trakt: {
      state: (connected: boolean) =>
        connected ? 'Trakt conectado' : 'Trakt não conectado',
      // The one name of the action, on every page (#348).
      link: (connected: boolean) =>
        connected ? 'ver a conexão' : 'Conectar o Trakt',
    },
    retry: 'Baixar de novo:',
    retryImdb: 'CSV do IMDb',
    retryLetterboxd: 'CSV do Letterboxd',
    pending: (n: number) =>
      n === 1 ? '1 filme espera você' : `${n} filmes esperam você`,
    resolve: 'resolver na fila',
    /** The list's fold, without a number: the list holds every Nota in
     * force, and the page's one count is her scale's (#1230). */
    list: 'Ver as Notas, uma a uma',
    /** Her Notas in force beyond her scale's (#1044): the ones she said in
     * a conversation, that a Dono told or that the pairwise questions
     * asked, which the list shows and the count leaves out. `name` null
     * on Meu gosto; elsewhere her name, never a pronoun the app can't
     * know (#1420). */
    apart: (all: number, scale: number, name: string | null) => {
      const rest = all - scale
      const notes = `${scale.toLocaleString('pt-BR')} ${scale === 1 ? 'nota' : 'notas'}`
      const others =
        rest === 1
          ? 'Outra veio de conversas e perguntas e não entra'
          : `Outras ${rest.toLocaleString('pt-BR')} vieram de conversas e perguntas e não entram`
      return name === null
        ? `${notes} ${scale === 1 ? 'sua' : 'suas'}. ${others} na sua escala.`
        : `${notes} de ${name}. ${others} na escala.`
    },
    empty: (own: boolean, name: string) =>
      own
        ? 'Nenhuma Nota ainda. Dê nota a filmes que você já viu, ou traga o seu histórico.'
        : `Nenhuma Nota ainda. Traga o histórico de ${name} do Letterboxd, do Trakt, do IMDb ou do Simkl.`,
    noDatabase: 'As Notas aparecem depois que o banco for reconstruído.',
  },
  contents: 'Nesta página',
  /** Gosto's chip for what she said of her taste: the tab (#1419). */
  said: 'O que você disse',
  owner: 'Dono',
  aliases: (aliases: readonly string[]) =>
    namesOnly(aliases).length === 0
      ? null
      : `também ${namesOnly(aliases).join(', ')}`,
  unknown: {
    title: 'Pessoa não encontrada',
    lead: 'Ninguém com esse nome nas Pessoas. O endereço pode ter mudado, ou a Pessoa foi tirada.',
    back: 'Ver as Pessoas',
  },
  unavailable: 'Não deu para abrir a Pessoa. O erro ficou registrado.',
  /** Correcting an item in place (#330). */
  edit: {
    open: 'Editar',
    label: (what: string) => `Editar ${what}`,
    cancel: 'Cancelar',
    /** Above the open form: which item it is, as it was. */
    heading: (kind: string) => `Editando ${kind}`,
    kinds: {
      veto: 'o Veto',
      stated: 'o Declarado',
      report: 'o Relato',
      seen: 'o Já visto',
    },
    /** In an item's line: the day of its last edit, after its own date. */
    on: (date: string) => `editado ${date}`,
    /** Beside the item an edit just saved. */
    saved: 'Editado',
    /** Another "Editar", or Esc, while the open form has changes. */
    held: 'Esta edição tem mudanças. Salve ou cancele antes de sair.',
    /** A Já visto's film stays: another film is another Já visto. */
    filmFixed: 'Para trocar o filme, tire este Já visto e ponha o certo.',
    /** The Fonte of an edit: left empty, the one it had stays. */
    sourceHint: 'de onde veio; em branco, fica a de antes',
    /** Why an item that came from elsewhere has no "Editar": where it
     * changes (#1299). */
    readOnly: (fromSession: boolean) =>
      fromSession ? 'mude em Contar como foi' : 'mude no site de onde veio',
  },
  remove: 'Tirar',
  removeLabel: (what: string) => `Tirar ${what}`,
  removing: 'Tirando…',
  /** "Tirar" asks first (#330). */
  removeSure: (what: string) => `Tirar ${what} de vez`,
  removeSureShort: 'Tirar de vez',
  removeKeep: 'Manter',
  removeWarning: 'Sai do arquivo e não volta.',
  save: 'Salvar',
  saving: 'Salvando…',
  imported: 'importado',
  fromFeedback: 'de uma Sessão',
  /** What a save or a Tirar did, by the ficha that posted it (#273):
   * "Veto gravado.", not where the file is. */
  savedIn: {
    vetos: {
      gravado: 'Veto salvo.',
      removido: 'Veto tirado.',
      editado: 'Veto editado.',
    },
    declarados: {
      gravado: 'Declarado salvo.',
      removido: 'Declarado tirado.',
      editado: 'Declarado editado.',
    },
    relatos: {
      gravado: 'Relato salvo.',
      removido: 'Relato tirado.',
      editado: 'Relato editado.',
    },
    vistos: {
      gravado: 'Já visto salvo.',
      removido: 'Já visto tirado.',
      editado: 'Já visto editado.',
    },
    favoritos: {
      gravado: 'Favoritos salvos.',
    },
    nome: {
      gravado: 'Nome salvo.',
    },
  } satisfies Record<string, Partial<Record<PersonNotice, string>>>,
  /** What the last form did, by her name (#273): every Pessoa is not
   * "ela". */
  notices: (name: string) =>
    ({
      gravado: 'Salvo.',
      igual: 'Já estava assim.',
      removido: 'Tirado.',
      editado: 'Editado.',
      pulada: 'Pergunta pulada. Ela volta uma vez, quando o assunto aparecer.',
      saiu: 'Pulada duas vezes, a pergunta saiu da lista.',
      respondida: 'Resposta salva como Declarado. A pergunta saiu da lista.',
      criada: `Pessoa criada. Conte aqui o gosto de ${name}.`,
      'acesso-dado': `Acesso dado. ${name} já entra no site e no conector com esse e-mail.`,
      'acesso-tirado': `Acesso tirado. ${name} não entra mais, e o gosto continua aqui.`,
      removida: 'Pessoa tirada.',
      'cuidador-tirado':
        'Essa conta não vê mais a sua Pessoa nem as suas Notas.',
    }) satisfies Record<PersonNotice, string>,
  refusals: (name: string) =>
    ({
      alvo: 'Esse filme ou nome não está no Catálogo. Busque de novo e escolha um resultado.',
      pedido:
        'Falta um campo ou um valor não vale. Confira o texto, o alvo e a Nota de 1 a 10.',
      item: `Esse item já não está no arquivo de ${name}.`,
      repetido: `Assim ele ficaria igual a outro item do arquivo de ${name}. Nada mudou.`,
      email: `Para entrar, ${name} precisa de um e-mail do Google válido.`,
      'email-usado': 'Esse e-mail já é de outra Pessoa.',
      'ja-dono': `${name} já tem acesso. Para trocar o e-mail, tire o acesso antes.`,
      'proprio-acesso': 'O seu próprio acesso não sai por aqui.',
      'nome-usado':
        'Outra Pessoa já tem esse nome. Escolha outro, com o sobrenome, por exemplo.',
      'nome-longo': 'O nome vai até 40 letras.',
      'nome-reservado': '"Dono" é uma palavra do filmes. Escolha outro nome.',
      nascimento: `Esse ano não dá uma idade de criança. Escreva o ano em que ${name} nasceu, com 4 algarismos.`,
      'e-dono': `${name} entra no site. Tire o acesso primeiro.`,
      'tem-import': `${name} tem histórico importado. Tire as importações primeiro.`,
      'em-sessao': `${name} está numa Sessão. O arquivo fica, para a Sessão continuar lendo o gosto.`,
      exportar: 'Não deu para gerar o CSV agora. Tente de novo daqui a pouco.',
      'meus-dados':
        'Não deu para montar o arquivo dos seus dados agora. Tente de novo daqui a pouco.',
      indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
      falha: 'Não deu para salvar. O erro ficou registrado.',
    }) satisfies Record<PersonRefusal, string>,

  // Fields.
  text: 'O que foi dito',
  /** The target's field (#273): a search, not an ID to paste. */
  target: 'Diga o quê: um filme, uma pessoa, um gênero ou um grupo',
  statementTarget: 'Sobre o quê',
  targetHint: 'opcional: um filme, uma pessoa, um gênero ou uma série',
  targetSearch: 'Busque pelo nome',
  /** Before the JavaScript, the field takes the ID. */
  idHint: 'tt… de um filme ou Q… de uma pessoa, gênero ou série',
  groupsLabel: 'ou um grupo',
  targetChip: (label: string, kind: string) => `${label} · ${kind}`,
  film: 'Filme',
  filmKind: 'filme',
  clearTarget: (label: string) => `Trocar ${label}`,
  reaction: 'Reação',
  noReaction: 'só menciona',
  source: 'Fonte',
  sourceHint: (fallback: string) => `opcional; sem ela, “${fallback}”`,
  ownSourceHint: 'opcional; sem ela, conta como dito por você',
  filmHint: 'tt… do Catálogo',
  rating: 'Nota',
  noRating: 'sem Nota',
  noGroup: 'nenhum',

  questions: {
    title: 'Perguntas abertas',
    empty: 'Nenhuma pergunta aberta.',
    skips: (n: number) => (n === 1 ? 'pulada 1 vez' : `pulada ${n} vezes`),
    answer: 'Responder com palavras',
    answerText: (name: string) => `A resposta de ${name}`,
    skip: 'Pular',
    skipping: 'Pulando…',
    /** One tap answers (#273): what she said, as the Declarado's text. */
    likes: 'Curte',
    dislikes: 'Não curte',
    likesText: (about: string | null) =>
      about === null ? 'curte' : `curte ${about}`,
    dislikesText: (about: string | null) =>
      about === null ? 'não curte' : `não curte ${about}`,
  },
  vetoes: {
    title: 'Vetos',
    empty: 'Nenhum Veto.',
    add: 'Acrescentar Veto',
    text: 'O Veto, como foi dito',
    placeholder: 'ex.: nunca vê terror',
    /** The phrase is optional once the target is there (#1275). */
    textHint: 'Opcional. Sem ela, o Veto fica “nunca mais”.',
    /** The new Veto's button names what it saves (#1239). */
    save: 'Salvar Veto',
  },
  /** The way to Como o app escolhe, where the elo weights took the place
   * of the Ajustes (#1300). */
  choice: {
    ownText:
      'Quanto pesa ter a mesma direção, o mesmo elenco ou o mesmo gênero de um filme de que você gostou fica em Como o app escolhe.',
    text: (name: string) =>
      `Quanto pesa, para ${name}, ter a mesma direção, o mesmo elenco ou o mesmo gênero de um filme de que gostou fica em Como o app escolhe.`,
    link: 'Ver Como o app escolhe',
  },
  stated: {
    title: 'Declarados',
    lead: (name: string) => `O que ${name} disse do próprio gosto.`,
    ownLead: 'O que você disse do seu gosto.',
    empty: 'Nenhum Declarado.',
    add: 'Acrescentar Declarado',
    source: 'conversa com o Dono',
  },
  reports: {
    title: 'Relatos',
    lead: (name: string) => `O que um Dono contou do gosto de ${name}.`,
    ownLead: 'O que outro Dono contou do seu gosto.',
    empty: 'Nenhum Relato.',
    add: 'Acrescentar Relato',
    source: reportSource,
  },
  seen: {
    title: 'Já vistos',
    empty:
      'Nenhum filme visto sem Nota. Os que têm Nota já contam como vistos.',
    add: 'Acrescentar Já visto',
    source: 'conversa com o Dono',
  },
  access: {
    title: 'Acesso',
    lead: (name: string) =>
      `Com acesso, ${name} vira Dono. Entra no site e no conector do Claude com o e-mail do Google e vê tudo da casa.`,
    none: 'Sem acesso.',
    owner: (email: string | null) =>
      email === null ? 'Tem acesso.' : `Entra com ${email}.`,
    email: PEOPLE.create.email,
    grant: 'Dar acesso',
    testUsers: PEOPLE.create.testUsers,
    revoke: 'Tirar acesso',
    revokeWarning: (name: string) =>
      `${name} não entra mais no site nem no Claude. O gosto fica.`,
    revokeConfirm: (name: string) => `Tirar o acesso de ${name}`,
    revoking: 'Tirando…',
  },

  reactions: {
    love: 'ama',
    like: 'gosta de',
    dislike: 'não gosta de',
    hate: 'odeia',
  } satisfies Record<Reaction, string>,
  /** A Declarado with no reaction, as the page says it. */
  about: 'sobre',
  /** A Declarado's text: a Letterboxd tag in words, the rest in quotes. */
  statementText: (text: string) => {
    const tag = /^tag: (.+)$/.exec(text)?.[1]
    return tag === undefined ? `“${text}”` : `Marcou com a tag “${tag}”`
  },
  /** Where a target's title leads: the film to its page in the app
   * (#1039), an entity to the Wikidata. */
  targetUrl: (id: string) =>
    id.startsWith('tt')
      ? `/filme/${encodeURIComponent(id)}`
      : `https://www.wikidata.org/wiki/${id}`,
  /** An engine label in plain words: "tag: chuva" is the tag “chuva”. */
  plainLabel: (label: string) => label.replace(/^tag: (.+)$/, 'a tag “$1”'),
  /** A Nota on the 1 to 10 scale she gives it on (the rating screen, the
   * Cartaz's Já vi): the engine keeps it from 0,5 to 5, so 4.5 is "nota 9 de 10"
   * (#268). */
  ratingText: (rating: number) => `nota ${ratingFromFive(rating)}`,
  sourceText,
  /** Where a Nota came from, by its service on the page of the Pessoa
   * (`name`), with the stars it had there when the source rates on 5:
   * "Letterboxd (4,5★)". */
  ratingSource: (rating: number, source: string | null, name = '') => {
    if (source === null) return null
    // The rating screen's Notas (the engine's `RATING_SCREEN_SOURCE`).
    if (source === 'notas no site') return 'Dar notas'
    // "Letterboxd do Bruno" on Bruno's own page: the service alone (#274).
    const service =
      name === ''
        ? null
        : (new RegExp(`^(.+?) d[eoa] ${escapeRegExp(name)}$`).exec(
            source,
          )?.[1] ?? null)
    const label = sourceText(service ?? source)
    if (label === null) return null
    return /letterboxd/i.test(label)
      ? `${label} (${String(rating).replace('.', ',')}★)`
      : label
  },
  /** What is wrong with a field, under it (`formProblem`). */
  fieldProblem: ({ field, problem }: { field: string; problem: string }) => {
    if (problem === 'rating') return 'A Nota vai de 1 a 10.'
    if (problem === 'film')
      return field === 'filme'
        ? 'Falta o filme: busque pelo título e escolha um resultado.'
        : 'O filme é o tt… dele no Catálogo.'
    if (problem === 'id')
      return 'Busque pelo nome e escolha um resultado do Catálogo.'
    if (problem === 'target')
      return 'Falta o alvo: um filme, uma pessoa, um gênero ou um grupo.'
    if (problem === 'both')
      return 'Escolha um só: o alvo ou o grupo. O Veto vale para um deles.'
    if (problem === 'reaction')
      return 'Uma reação precisa de um alvo: diga sobre o quê.'
    if (problem === 'unpicked')
      return field === 'filme'
        ? 'Escolha um resultado da busca para o filme.'
        : 'Escolha um resultado da busca para o alvo.'
    return REQUIRED[field] ?? 'Falta preencher este campo.'
  },
} as const

/** The aliases that are names: "eu", how the Dono says herself in the
 * chat, is not one to show. */
const namesOnly = (aliases: readonly string[]) =>
  aliases.filter((alias) => alias.trim().toLowerCase() !== 'eu')

/** "Vetos, Declarados e Relatos". */
const listed = (titles: readonly string[]) =>
  titles.length === 1
    ? (titles[0] ?? '')
    : `${titles.slice(0, -1).join(', ')} e ${titles.at(-1)}`

const REQUIRED: Record<string, string> = {
  texto: 'Falta o texto: o que foi dito.',
  filme: 'Falta o filme: busque pelo título e escolha um resultado.',
  email: 'Falta o e-mail do Google.',
  nome: 'Falta o nome.',
  ano: 'Falta o ano em que nasceu.',
}

/** A row's small text action (Editar, Tirar on Você disse, #1456): the
 * design system's quiet button, no box, 44px tall. */
export const ROW_ACTION = buttonClass({ variant: 'quiet' })
