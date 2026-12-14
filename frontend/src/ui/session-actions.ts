import type {
  ProgramAnswer,
  ProgramSaveRefusal,
} from '#/content/list-filter-params'
import { REQUEST_READING_MAX_LENGTH } from '@filmes/engine/reading-limits'
import type { ReplyRefusal, SessionNotice } from '#/content/owner'
import type {
  SessionRequestRefusal,
  SessionEditRefusal,
} from '#/content/session-request'
import { buttonClass } from './ds/button-class'
import { CHOSEN_PRESSED } from './ds/chosen'
import { cx } from './ds/cx'
import type { ImportSource, GallerySearch } from '#/content/gallery-search'

export type ControlValues =
  | [string, string][]
  | Record<string, string | number | undefined | null | readonly string[]>

/** Collect a custom control's current value with the native controls, including
 * when a preview reads the form. React removes the listener on unmount. */
export const controlValues =
  (values: ControlValues | (() => ControlValues)) =>
  (element: HTMLElement | null) => {
    const form = element?.closest('form')
    if (!element || !form) return
    const add = ({ formData }: FormDataEvent) => {
      if (element.closest('fieldset[disabled]')) return
      const data = typeof values === 'function' ? values() : values
      for (const [name, value] of Array.isArray(data)
        ? data
        : Object.entries(data)) {
        if (value == null) continue
        if (typeof value === 'object')
          for (const entry of value) formData.append(name, entry)
        else formData.append(name, String(value))
      }
    }
    form.addEventListener('formdata', add)
    return () => form.removeEventListener('formdata', add)
  }

export const REWATCH = {
  label: 'Já vi, mas reveria',
  group: (n: number, show = false) =>
    `Já vi, mas reveria ${show ? 'a série' : 'o filme'} ${n}`,
  /** The link the row is folded behind. */
  open: 'Já vi, mas reveria…',
  /** A Presente's pill, which shows only her name. */
  person: (name: string) => `${name} reveria`,
  /** The film sheet's button, pressed or not. */
  sheet: 'Já vi, mas reveria',
  /** Under the film sheet's button, once pressed. */
  sheetOn: 'Vai junto com o seu voto: o filme fica na lista.',
  /** A guest's reveria in the Dono's list of answers that wait. */
  waiting: (film: string) => `Já viu ${film}, mas reveria`,
} as const

/** The Dono's Programas (#635): saving one from a session form, and Meu
 * gosto's list, with the ones the app comes with (#1154). */
export const PROGRAMS = {
  /** The tag before an own Programa's summary, on the form's chips. */
  own: 'seu',
  save: {
    summary: 'Salvar como Programa',
    lead: 'Guarda com um nome os Climas e as Restrições marcados, para marcar tudo de novo com um toque.',
    name: 'Nome do Programa',
    nameHint: 'até 40 letras, diferente dos seus outros Programas',
    submit: 'Salvar Programa',
    saved:
      'Programa salvo. Ele aparece depois dos Programas que já vêm no app.',
  },
  list: {
    title: 'Programas',
    lead: 'Os que já vêm no app e os seus, como aparecem em Nova Sessão. O que você muda ou exclui aqui vale só para você.',
    empty:
      'Nenhum Programa. Em Nova Sessão, marque os Climas e as Restrições e toque em Salvar como Programa.',
    /** Whose each one is, before what it marks. */
    fixed: 'do app',
    changed: 'do app, mudado por você',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o Programa ${name}`,
    name: 'Nome',
    editSubmit: 'Salvar Programa',
    editSubmitting: 'Salvando…',
    remove: 'Excluir',
    removeLabel: (name: string) => `Excluir o Programa ${name}`,
    restoreLead:
      'Você mudou ou excluiu Programas do app. Restaurar traz todos de volta como vieram; os que você criou ficam.',
    restore: 'Restaurar padrões',
  },
  refusals: {
    'programa-nome': 'Dê ao Programa um nome de até 40 letras.',
    'programa-usado':
      'Já existe um Programa com esse nome. Escolha outro nome.',
    'programa-vazio':
      'Marque pelo menos um Clima ou uma Restrição para salvar o Programa.',
  } satisfies Record<ProgramSaveRefusal, string>,
}

/** What Meu gosto says after a post (`?programa=`). */
export const PROGRAM_ANSWERS = {
  salvo: 'Programa salvo.',
  tirado: 'Programa excluído.',
  restaurado: 'Programas do app restaurados.',
  ...PROGRAMS.refusals,
  'programa-campos':
    'Confira a duração (em minutos), os anos (de 1870 a 2100) e a idade da criança (até 17).',
  'programa-sumiu':
    'Esse Programa não existe mais. Recarregue a página para ver os seus.',
  indisponivel:
    'Não deu para mexer nos Programas agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para mexer nos Programas. O erro ficou registrado.',
} satisfies Record<ProgramAnswer, string>

/** The answers that are not refusals. */
export const PROGRAM_DONE: ReadonlySet<ProgramAnswer> = new Set<ProgramAnswer>([
  'salvo',
  'tirado',
  'restaurado',
])

export const SEEN_AND_RATING = {
  label: 'Já vistos e classificação',
  rating: 'Classificação',
}

const quoted = (words: string) => `“${words}”`

/** "A", "A ou B", "A, B ou C". */
const either = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} ou ${items.at(-1)}`

/** The runs of words a reading did not understand: “a”, “b”. */
const runs = (words: readonly string[]) => words.map(quoted).join(', ')

/** A name or title a reading could not decide: “X” pode ser A ou B. */
const ambiguity = (words: string, candidates: readonly string[]) =>
  candidates.length === 0
    ? `${quoted(words)} não está no Catálogo`
    : `${quoted(words)} pode ser ${either(candidates)}`

const films = (n: number) =>
  n === 0 ? 'nenhum filme' : n === 1 ? '1 filme' : `${n} filmes`

/** "a", "a e b", "a, b e c". */
const andNames = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A reading's item as a person says it (#272): "Presente: Iara" is
 * "Iara", and the logged-in Dono is "você"; "Clima: leve" is "leve". */
export const spoken = (label: string, owner?: string): string => {
  const person = /^Presente: (.+)$/.exec(label)?.[1]
  if (person !== undefined) return person === owner ? 'você' : person
  return label.replace(/^Clima: /, '')
}

export const SESSIONS = {
  /** The way back of a Hoje screen (#991). */
  today: 'Hoje',
  unavailable: 'Não deu para abrir as Sessões. O erro ficou registrado.',
  films,

  list: {
    title: 'Sessões',
    create: 'Nova Sessão',
    filters: 'Filtrar Sessões',
    all: 'Todas',
    pending: 'Para contar',
    /** After Excluir (#936). */
    deleted: 'Sessão excluída.',
    empty: 'Nenhuma Sessão ainda.',
    emptyLead:
      'Uma Sessão é uma noite de filme: você diz quem vai assistir, e a prateleira traz os filmes com o porquê de cada um.',
    emptyAction: 'Pedir filme',
    pendingEmpty: 'Nenhuma Sessão esperando o Como foi.',
    pendingEmptyLead: 'Depois de ver um filme, conte aqui como foi.',
    feedback: 'Contar como foi',
    /** "Viram <title>": the title set apart in italic (#1427). */
    saw: 'Viram',
    outside: 'Viram um filme fora do Catálogo',
    nothing: 'Não viram nada',
    /** A row's state (#272). */
    /** Her Sessions' Estatísticas (#623). */
    stats: 'Estatísticas',
    toTell: 'para contar',
    /** Open on the day it was opened: nothing to tell yet (#936). */
    open: 'aberta',
    told: 'contada',
    /** After the open Session's first three titles (#272). */
    more: (count: number) => ` e mais ${count}`,
    /** The row's caption: who watched, "Você" first (#1427). */
    who: (you: boolean, others: readonly string[]) =>
      andNames(you ? ['Você', ...others] : others),
  },

  session: {
    title: 'Sessão de',
    unknown: 'Não encontrei essa Sessão.',
    unknownLead: 'O endereço pode estar errado, ou a Sessão é de outro Dono.',
    toList: 'Ver Sessões',
    toNew: 'Pedir filme',
    /** The ⋯ menu of the page's head (#272). */
    menu: 'Mais ações da Sessão',
    /** The ⋯'s sheet, its title (#1533). */
    menuTitle: 'Sessão',
    /** Its group's Estatísticas (#623). */
    groupStats: 'Estatísticas deste grupo',
    /** The ⋯'s undo of tonight's film, the match too (#1511). */
    reopen: 'Desfazer o filme de hoje',
    /** The Dono's own swipe on the Link da Sessão (#376). */
    vote: 'Votar',
    /** Unfinished turns kept in this browser (#1530). */
    voteBack: 'Voltar à votação',
    /** Before the Presentes' names in the head, for the screen reader
     * (#1090). */
    attendeesLabel: 'Presentes:',
    notices: {
      aberta: 'Sessão aberta.',
      regerada:
        'Recomendação refeita. No topo do Cartaz, o que saiu e quantos entraram.',
      anotada: 'Resposta salva na Sessão. A lista não mudou.',
      'perguntas-gravadas':
        'Respostas salvas. O escolhido de cada par ganhou uma Nota fraca e o outro ficou como Já visto.',
      'perguntas-descartadas': 'Respostas descartadas.',
      contada: 'Feedback salvo e Sessão fechada.',
      corrigida: 'Correção salva.',
      hoje: 'Filme de hoje confirmado. Os Votos fecharam.',
      reaberta: 'Match desfeito. Os Votos estão abertos de novo.',
      'ja-contada':
        'Esta Sessão já foi contada. Mude em Corrigir o que contei.',
    } satisfies Record<SessionNotice, string>,
    /** Right after Contar (#1358), the merge with a Como foi too: the
     * film told, by its title, and that each Nota went in; null is "não
     * vimos nada", a null title a film outside the Catálogo. */
    toldNotice: (chosen: { title: string | null } | null, alone: boolean) =>
      chosen === null
        ? alone
          ? 'Gravado: você não viu nada.'
          : 'Gravado: vocês não viram nada.'
        : `Gravado: ${chosen.title ?? 'um filme fora do Catálogo'}, ${alone ? 'com a sua nota' : 'com a nota de cada um'}.`,
    /** Her Contar came after another Dono's (#1287): who told it, by the
     * head's label ("Você" when it was her, in another tab). */
    toldBy: (name: string) =>
      `${name} já contou esta Sessão. Mude em Corrigir o que contei.`,
    refusals: {
      nada: 'Nada marcado ainda.',
      leitura:
        'Não entendi parte do acrescentar, e nada foi salvo. Corrija o texto ou envie assim mesmo.',
      texto:
        'A resposta não bate com o Cartaz desta Sessão. Recarregue a página e marque de novo.',
      fechada: 'Esta Sessão já está fechada.',
      regerar:
        'A resposta ficou salva, mas não deu para refazer a Recomendação agora. Tente de novo daqui a pouco.',
      hoje: 'Esse filme saiu da lista. Veja a sugestão de novo.',
      'hoje-presente':
        'Só um Dono entre os Presentes confirma o filme de hoje.',
      indisponivel:
        'Não deu para salvar a resposta agora. Tente de novo daqui a pouco.',
      falha: 'Não deu para salvar. O erro ficou registrado.',
    } satisfies Record<ReplyRefusal, string>,
    addition: (text: string) =>
      `Anotei “${text}” nesta Sessão. Para guardar um gosto,`,
    additionLink: 'vá à página da Pessoa.',
    /** "Enviar assim" kept the acrescentar and redid nothing (#1293): only
     * what happened. */
    additionNoted: (text: string) =>
      `${quoted(text)} ficou como anotação; a lista não mudou.`,
    /** The acrescentar as the Leitura do pedido read it (#200). */
    additionRead: (text: string) => `Você acrescentou “${text}”.`,
    /** What the acrescentar put in the request, as it is now (#1352). */
    additionAdded: (labels: readonly string[]) =>
      `O pedido agora é ${labels.join(', ')}.`,
    /** The kept films a redo took out, under one heading (#1352). */
    keptLeft: 'Saíram da lista',
    /** Who the acrescentar brought in (#272): "Rosa entrou na Sessão." */
    additionPeople: (names: readonly string[]) =>
      names.length === 1
        ? `${capital(names[0] ?? '')} entrou na Sessão.`
        : `${capital(andNames(names))} entraram na Sessão.`,
    additionNotUnderstood: (words: readonly string[]) =>
      `Deixei ${runs(words)} só como anotação.`,
    additionAmbiguous: (words: string, candidates: readonly string[]) =>
      candidates.length === 0
        ? `${ambiguity(words, candidates)}.`
        : `${ambiguity(words, candidates)}. Diga qual na próxima vez.`,
    additionTaste: 'Para guardar um gosto,',
    /** The sentence of Nova Sessão, read by Recomendar (#1071). */
    sentenceRead: (labels: readonly string[]) =>
      `Da sua frase, entendi: ${labels.join(', ')}.`,
    sentenceNothing: 'Não consegui tirar nada da sua frase para o pedido.',
    sentenceLeftOut: (words: readonly string[]) =>
      `Deixei ${runs(words)} de fora.`,
    closed: 'Fechada',
    /** A told Session opens with what they saw (#272); plain words, no
     * tape jargon (#1043). */
    returned: 'Sessão contada',
    returnedNothing: 'Não viram nada da prateleira.',
    /** The chosen film the Catálogo does not have (#1034). */
    outsideCatalog: 'Um filme fora do Catálogo',
    again: 'Pedir filme de novo com essa turma',
    /** A Dono who was there corrects a told Session (#344). */
    correct: 'Corrigir o que contei',
    /** The film they saw, into her own Diário: telling a Session does not
     * write one (#973). */
    diary: 'Registrar no Diário',
    /** The Cartaz's stars and comments on the film they saw (#272). */
    onCartaz: 'No Cartaz:',
    stars: (n: number) => `${n} de 5 ★`,
    others: (n: number) =>
      n === 1 ? 'O outro filme da prateleira' : `Os outros ${n} da prateleira`,
    shelf: 'A prateleira da noite',
  },

  editAttendees: {
    title: 'Editar Presentes',
    back: 'Voltar à Sessão',
    redo: 'Refazer com estes Presentes',
    correct: 'Continuar para a correção',
    /** While the redo runs, the page from before stays (#1084). */
    redoing: 'Refazendo a lista…',
    refusals: {
      vazio: 'Escolha pelo menos uma Pessoa.',
      falha:
        'Não deu para editar os Presentes agora. Tente de novo daqui a pouco.',
    },
  },
  form: {
    title: 'Nova Sessão',
    label: 'Nova Sessão',
    attendees: 'Quem vai assistir?',
    /** Under the Presentes, before the links to the rating mode of
     * those below the ruler's minimum (#571, #933). */
    fewRatings: 'Poucas Notas, a lista acerta menos:',
    /** With more than one of them: the names follow, each a link. */
    fewRatingsMany: 'Poucas Notas, a lista acerta menos. Avaliar o que já viu:',
    /** The Dono herself, among those names. */
    ratingModeOwnShort: 'você',
    /** Under the Presentes of Nova Sessão (#971): a Pessoa made right
     * there, by name, and checked. */
    addPerson: {
      label: 'Vai ver com alguém?',
      hint: 'Escreva o nome.',
      submit: 'Acrescentar',
      submitting: 'Salvando…',
      added: (name: string) => `Pronto: ${name} vai assistir.`,
    },
    /** Who is not a chip of "Quem vai assistir?" (#1156): whom she follows
     * and the Pessoas without a Conta she keeps, by name. */
    others: {
      label: 'Chamar mais alguém',
      hint: 'Quem você segue e as Pessoas de que você cuida.',
      placeholder: 'Buscar pelo nome',
      list: 'Pessoas para chamar',
      choose: 'Escolha',
      none: 'Ninguém com esse nome.',
      create: 'Criar pessoa nova',
      createNamed: (name: string) => `Criar pessoa nova: ${name}`,
    },
    ratingModeLabel: (name: string) => `Avaliar o que ${name} já viu`,
    ratingModeOwnLabel: 'Avaliar o que já vi',
    rule: 'Regra de escolha',
    rules: {
      padrao: 'Padrão, favorece quem gostou menos nas últimas Sessões',
      media: 'Média dos Presentes',
      de: 'O gosto de uma Pessoa',
    },
    /** Films or Séries de TV (#512). */
    kind: 'Filme ou série?',
    kinds: { filme: 'Filme', serie: 'Série' },
    by: 'De quem',
    byHint: 'se a Regra for pelo gosto de uma Pessoa',
    byNone: 'ninguém',
    moods: 'Clima',
    moodsLead: 'Puxa a lista para esse lado; não tira filme.',
    /** The card's name (#1166): the Programas (#402), the Climas and the
     * time, a group each. */
    choices: 'Programa, Clima e tempo',
    choicesNoPrograms: 'Clima e tempo',
    presets: 'Programa',
    /** What a Programa marks, after its chip. */
    presetSummary: {
      since: (year: number) => `desde ${year}`,
      until: (year: number) => `até ${year}`,
      language: (code: string) => `idioma ${code}`,
    },
    count: 'Quantos filmes',
    countHint: 'deixe em branco para usar o padrão',
    words: 'Em uma frase',
    wordsHint: 'opcional. Ler preenche o pedido.',
    wordsPlaceholder: 'algo leve, até 2h',
    read: 'Ler',
    /** The bar's who while only the Dono is checked (#272). */
    alone: 'Só você',
    /** "Para vocês dois", "Para vocês três": the bar's who (#272), as a
     * phrase, not a stray caption (#1298). */
    together: (n: number) =>
      `Para vocês ${['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis'][n] ?? n}`,
    /** "Para Iara": one Presente who is not the Dono (#1298). */
    forOne: (name: string) => `Para ${name}`,
    /** The bar's Restrições, as the Cartaz's label says them (#272). */
    night: {
      /** A Session of Séries de TV (#512). */
      show: 'série',
      noMoods: (names: readonly string[]) => `nada ${names.join(' nem ')}`,
      onlyMoods: (names: readonly string[]) => `só ${names.join(' ou ')}`,
      /** "nota 8+", "nota 7,5+" (#648). */
      minRating: (rating: number) =>
        `nota ${String(rating).replace('.', ',')}+`,
      noSlow: 'nada lento',
      noViolence: 'nada violento',
      noSad: 'nada triste',
      unseen: 'ninguém viu',
      /** "Só filmes que ninguém viu" turned off (#996). */
      seenToo: 'já vistos também',
      watchlistOnly: 'só das listas',
      /** As the Cartaz's top says it (#500). */
      onlyOurs: 'só no que vocês têm',
      child: (age: string) =>
        age === '0' ? 'com criança' : `com criança de ${age} anos`,
      /** The years, the language, the triggers and the votes, each as the
       * Cartaz's label says it (#1103). */
      years: (since: number | null, until: number | null) =>
        until === null
          ? `de ${since} em diante`
          : since === null
            ? `até ${until}`
            : `entre ${since} e ${until}`,
      language: (code: string) => `idioma original: ${code}`,
      triggers: (themes: readonly string[]) =>
        `sem ${themes.map((t) => `“${t}”`).join(', ')}`,
      minVotes: (votes: number) =>
        `${votes.toLocaleString('pt-BR')}+ votos no IMDb`,
      /** The filter sheet's values but the Climas, counted (#1040): a
       * genre she included is a filter, not a limit. */
      filters: (n: number) => `+ ${n} ${n === 1 ? 'filtro' : 'filtros'}`,
    },
    reading: {
      understood: (labels: readonly string[]) =>
        `Entendi: ${labels.join(', ')}.`,
      /** A title the Catálogo does not have, and the search for it. */
      missing: (words: string) => `Não achei ${quoted(words)} no Catálogo.`,
      missingSearch: 'Buscar em “Parecido com um filme?”',
      nothing: 'Não consegui preencher o pedido pela frase.',
      notUnderstood: (words: readonly string[]) =>
        `Deixei ${runs(words)} de fora.`,
      ambiguous: (
        items: readonly { words: string; candidates: readonly string[] }[],
      ) =>
        `Confira no formulário. ${items
          .map(({ words, candidates }) => ambiguity(words, candidates))
          .join('. ')}.`,
      /** A title of several films: each with “Usar”, as the search. */
      similarAmbiguous: (words: string) =>
        `Qual destes filmes você quis dizer com ${quoted(words)}?`,
      busy: 'Lendo…',
    },
    constraints: 'Restrições',
    constraintsLead: 'Marque só os limites desta noite.',
    /** The duration out of the fold (#272), under its own question. */
    time: 'Quanto tempo vocês têm?',
    duration: 'Duração máxima',
    /** The Duração mínima (#540). */
    minDuration: 'Duração mínima',
    durationHint: 'em minutos',
    /** Under the other maximum, which takes the time as the chips say it
     * (#1424). */
    durationTyped: 'ex.: 1h40 ou 100 minutos',
    /** The chips' "no limit" (#1043). */
    /** The minutes field under the chips, for any other time. */
    durationOther: 'Outra duração máxima',
    /** The chip that opens it (#1157). */
    durationOtherChip: 'outra',
    since: 'Lançado desde',
    until: 'Lançado até',
    yearHint: 'ano',
    language: 'Idioma original',
    languageHint: 'ex.: português',
    child: 'Criança',
    /** Under a child Programa, as chips (#1103). */
    youngestAge: 'Idade da criança mais nova',
    youngestAgeLead: 'L: só filmes livres. 10 ou 12: até essa idade.',
    /** The lead when the chips start on a marked child's age (#1276). */
    youngestAgeOf: (name: string, age: number) =>
      age === 0
        ? `A de ${name}: só filmes livres. L, 10 e 12 trocam a classificação.`
        : `${age} anos, a idade de ${name}. L, 10 e 12 trocam a classificação.`,
    /** The chips' ages: "L" is 0, a child with no age (only "livre"). */
    youngestAges: [
      { value: 0, label: 'L' },
      { value: 10, label: '10' },
      { value: 12, label: '12' },
    ],
    childNone: 'sem criança',
    childNoAge: 'com criança, só filmes livres',
    childAge: (age: number) => (age === 1 ? '1 ano' : `${age} anos`),
    triggers: 'Gatilhos a evitar',
    /** The Does the Dog Die topics, which come in English (#1296). */
    triggersHint:
      'Temas do Does the Dog Die, em inglês e separados por vírgula, como a dog dies, jump scares.',
    similar: 'Parecido com',
    similarHint: 'IDs do IMDb (tt…), separados por vírgula',
    similarNone: 'Nenhum filme ainda. Busque acima e toque em Usar.',
    unseen: 'Só filmes que ninguém viu',
    /** The "Já vi?" of the Sessão's Filtros (#1294). */
    seenLabel: 'Já viram?',
    unseenOnly: 'Só o que ninguém viu',
    unseenToo: 'Também os já vistos',
    /** Nova Sessão's rating line: the age is the Presentes' (#1276). */
    ratingByChild:
      'Segue a criança mais nova: marque-a em Quem vai assistir, ou escolha um Programa com criança.',
    noSlow: 'Nada lento',
    noViolence: 'Nada violento',
    noSad: 'Nada triste',
    /** Only films on some Presente's watchlist (#504). */
    watchlistOnly: 'Só das nossas listas',
    /** The Climas turned away (#272): “nada de terror”. */
    noMoods: 'Nada de',
    /** Over the Climas' chips under “nada de” (#346). */
    noMoodsHint: 'tira os filmes dos Climas marcados',
    /** The only Climas (#444): “só terror”. */
    onlyMoods: 'Só de',
    /** Over the Climas' chips under “só de” (#444). */
    onlyMoodsHint: 'deixa só os filmes do gênero dos Climas marcados',
    /** The Nota mínima (#648): its select and choices ("8+"). */
    minRating: 'Nota mínima no IMDb',
    minRatingNone: 'Qualquer',
    minRatingChoice: (rating: number) => `${String(rating).replace('.', ',')}+`,
    /** The fewest IMDb votes (#648): "50.000+". */
    minVotes: 'Votos no IMDb',
    minVotesNone: 'Qualquer',
    minVotesChoice: (votes: number) => `${votes.toLocaleString('pt-BR')}+`,
    seriesOrder: 'Série na ordem',
    seriesOrderLead:
      'Na opção padrão, a continuação só entra se todo mundo viu o filme anterior. Vale para séries de filmes, não para franquias como Marvel ou Star Wars.',
    seriesOrders: {
      anterior: 'Só se viram o anterior',
      todos: 'Só se viram todos os anteriores',
      'tanto-faz': 'Tanto faz',
    },
    seriesOrderDefault: 'padrão',
    submit: 'Recomendar',
    submitting: 'Abrindo…',
    /** The open Session of today the Dono is in (#548), by the others'
     * names and the hour it opened ("20h05"), so she knows which one
     * (#1037). */
    today: (others: readonly string[], at: string | null) => {
      const when = at ? ` às ${at}` : ''
      return others.length > 0
        ? `Você já abriu a Sessão de hoje com ${andNames(others)}${when}.`
        : `Você já abriu uma Sessão só sua hoje${when}.`
    },
    /** After it, once the Dono presses Recomendar (#933). */
    todayAsk: 'Continuar nela ou abrir outra?',
    continueToday: 'Continuar nela',
    another: 'Abrir outra',
    searchFold: 'Parecido com um filme?',
    searchLabel: 'Buscar um filme',
    details: 'Mais opções',
  },

  refusals: {
    frase: 'Escreva a frase antes de tocar em “Ler”.',
    'frase-longa': `A frase passa de ${REQUEST_READING_MAX_LENGTH} caracteres. Encurte e toque em “Ler” de novo.`,
    presentes: 'Marque pelo menos um Presente.',
    de: '“O gosto de uma Pessoa” precisa de uma Pessoa entre os Presentes.',
    quantos: 'Escolha de 1 a 50 filmes.',
    duracao: 'A duração máxima precisa ser de pelo menos um minuto.',
    'duracao-min': 'A duração mínima precisa ser de pelo menos um minuto.',
    anos: 'Use anos de quatro dígitos, do mais antigo para o mais recente.',
    crianca: 'A idade da criança vai de 0 a 17.',
    nota: 'Escolha a nota mínima na lista, de 7,5 a 9,5.',
    votos: 'Os votos mínimos vão de 1.000 a 1.000.000.',
    parecido:
      '“Parecido com” leva IDs do IMDb (tt…) de filmes do Catálogo, separados por vírgula.',
    servicos:
      'Marque pelo menos um serviço em “Só o que temos”, ou desligue o filtro.',
    com: '“Com” leva diretores, roteiristas ou atores com filme no Catálogo: escolha cada um na busca.',
    pessoa:
      'Alguém da lista saiu do cadastro. Recarregue a página e marque quem vai assistir.',
    pedido: 'Um valor do formulário não vale. Confira e peça de novo.',
    ...PROGRAMS.refusals,
    'limite-sessoes':
      'Sua conta já tem o máximo de Sessões abertas. Conte como foi ou exclua uma antes de abrir outra.',
    indisponivel: 'Não deu para recomendar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<SessionRequestRefusal, string>,
} as const

/** The edit form of an open Session (#372). */
export const SESSION_EDIT = {
  /** Nova Sessão's fields, the same here. */
  form: SESSIONS.form,
  unavailable: SESSIONS.unavailable,
  back: 'Voltar à Sessão',
  title: 'Editar o pedido',
  label: 'Editar o pedido da Sessão',
  lead: 'Os filmes que ainda valem ficam no lugar; os outros dão vaga a novos. Mudar o Clima troca a lista toda.',
  /** In the head's ⋯ menu of an open Session. */
  menu: 'Editar pedido',
  /** Come from the Cartaz's acrescentar with a list filter (#1221). */
  filled: (words: readonly string[]) =>
    `${words.map((w) => `“${w}”`).join(', ')}, do Cartaz, já ${words.length > 1 ? 'estão' : 'está'} nos Filtros. Para valer, toque em Salvar e refazer.`,
  words: 'O pedido',
  wordsHint: 'opcional. As palavras ficam guardadas com a Sessão.',
  submit: 'Salvar e refazer',
  /** The save bar's line (#1166): what this edit puts in and takes out of
   * the request, against the form as it came. */
  changed: (added: readonly string[], removed: readonly string[]) =>
    added.length + removed.length === 0
      ? 'Nada mudou ainda.'
      : [
          added.length > 0 ? `Entra: ${added.join(' · ')}.` : null,
          removed.length > 0 ? `Sai: ${removed.join(' · ')}.` : null,
        ]
          .filter((part) => part !== null)
          .join(' '),
  unknown: 'Não encontrei essa Sessão.',
  closed:
    'Esta Sessão já foi contada: o pedido dela não muda mais. Para mudar quem estava, use Corrigir o que contei.',
  absent: 'Só quem estava na Sessão edita o pedido dela.',
  refusals: {
    ...SESSIONS.refusals,
    fechada:
      'Esta Sessão foi contada enquanto você editava: o pedido dela não muda mais.',
    ausente: 'Só quem estava na Sessão edita o pedido dela.',
  } satisfies Record<SessionEditRefusal, string>,
}

/** The fold of the earlier acrescentares on the request (#1092). */
export const EARLIER_ADDITIONS = 'pedido anterior'

/** An acrescentar on the request (#1352): her words as a quiet line, never
 * in a chip's shape, which reads as a filter that is on. */
export const ANNOTATION = (words: string) => `anotação: “${words}”`

// Hoje é este (#398): the words of tonight's film on the Cartaz and on the
// Link da Sessão.

/** Who still owes her Votos: the Dono who looks (`you`) and the others
 * by name. */
export type Missing = {
  readonly you: boolean
  readonly others: readonly string[]
}

/** "Falta o seu Voto e os de Iara e Teo.", "Falta o Voto de Iara.",
 * "Faltam os Votos de Iara e Teo." (#966). */
const missingVotes = ({ you, others }: Missing) => {
  if (you)
    return others.length === 0
      ? 'Falta o seu Voto.'
      : `Falta o seu Voto e ${others.length === 1 ? 'o' : 'os'} de ${andNames(others)}.`
  return others.length === 1
    ? `Falta o Voto de ${andNames(others)}.`
    : `Faltam os Votos de ${andNames(others)}.`
}

export const TONIGHT = {
  /** The suggestion, still to confirm. */
  suggested: 'Hoje é este?',
  /** A Dono confirmed it. */
  confirmed: 'Hoje é este',
  /** The Votos' match confirmed it (#1511): the caption over its title. */
  match: 'Deu match',
  /** The mark beside it, once confirmed (#1359). */
  confirmedMark: 'Confirmado',
  first: 'O que teve mais sins',
  /** Why it comes first, each part its own sentence (#1649): "O que teve
   * mais sins. Porque você gosta de Rui Tavares." */
  why: (parts: readonly string[]) =>
    parts.map((part) => (/[.!?]$/u.test(part) ? part : `${part}.`)).join(' '),
  /** The Cartaz section title of one film, in the singular: "Ligados a
   * X" is "Ligado a X" here (#1043). The Aposta's title, a bare word
   * under the film, says what the bet is (#1298). */
  reason: (title: string) =>
    title === 'Aposta'
      ? 'Uma aposta: quem tem gosto parecido deu nota alta'
      : title
          .replace(/^Ligados a /, 'Ligado a ')
          .replace(/^Parecidos com /, 'Parecido com '),
  /** Who has not sent her Votos yet, with the suggestion of the Votos so
   * far shown. */
  sofar: (missing: Missing) =>
    `Com os Votos de agora. ${missingVotes(missing)}`,
  /** Who has not sent her Votos yet, before the Dono asks. */
  waiting: (missing: Missing) => missingVotes(missing),
  ask: 'Sugerir com os Votos de agora',
  confirm: 'Confirmar',
  confirming: 'Salvando…',
  /** Whoever cannot confirm: the Dono who opened it, by name when the
   * screen knows it (#1238). */
  ownerConfirms: (owner: string | null = null) =>
    owner ? `${owner} confirma o filme.` : 'Quem abriu a Sessão confirma.',
  /** On the link, a Dona who did not open the Session: she confirms on
   * the Cartaz, logged in (#1238). */
  confirmOnCartaz: 'Confirmar no Cartaz',
  closed: 'Os Votos fecharam.',
  /** MCP Apps: the chat's message once a Dono confirmed on the Cartaz. */
  told: (title: string) => `Hoje é este: ${title}.`,
  /** MCP Apps: the confirmation did not go. */
  failed: 'Não deu para confirmar. Tente de novo ou diga no chat.',
  after: 'Depois do filme, conte como foi.',
  tell: 'Contar como foi',
  /** Todos toparam (#647): a film every Presente sent a yes to. */
  allYes: (title: string) => `Todos toparam ${title}`,
  /** Hoje é este when it is the film Todos toparam (#1036): one card. */
  allYesTonight: 'Todos toparam: hoje é este?',
} as const

/** Surpreenda-me (#652): a film drawn from the Session's list. */
export const SURPRISE = {
  ask: 'Surpreenda-me',
  heading: 'Surpresa',
  how: 'Sorteado entre os filmes da lista: os primeiros têm mais chance.',
  /** Accepting the drawn film (#935). */
  accept: 'Hoje é este',
  other: 'Outro',
  drop: 'Deixa pra lá',
  done: 'Todos os filmes da lista já saíram no sorteio.',
  again: 'Sortear de novo',
  /** For the reader while the draw comes (#1041). */
  drawing: 'Sorteando…',
} as const

// The Hoje screens' buttons in the Sala de cinema (#991, DESIGN.md
// Buttons), under the names the screens already used: `primary` and `big`
// are the screen's one velvet button (`big` the whole width, 52px);
// `option` is every other action, secondary, and reads as chosen when
// pressed (`aria-pressed`: the one chosen look of `ds/chosen.ts`, the
// velvet outline on the light velvet, in bold, #1215, #1350; never only the colour, since the screen reader
// hears "pressionado"); `commit` is the
// decisive step of a form when the velvet is taken, the secondary in bold;
// `link` is the quiet one, with no inline padding, so its words line up
// with the column's edge on their own row (#1462). A `className` passed in replaces the classes it
// conflicts with.

type Variant = 'primary' | 'big' | 'option' | 'commit' | 'link'

const PRESSED = `aria-pressed:border-2 ${CHOSEN_PRESSED}`

export function buttonVariants({
  variant = 'primary',
  className,
}: { variant?: Variant; className?: string } = {}) {
  const base =
    variant === 'big'
      ? buttonClass({ size: 'lg' })
      : variant === 'primary'
        ? buttonClass()
        : variant === 'link'
          ? buttonClass({ variant: 'quiet', className: 'justify-start px-0' })
          : buttonClass({
              variant: 'secondary',
              className: cx(
                'bg-raised text-fg',
                variant === 'commit' ? 'font-bold' : PRESSED,
              ),
            })
  return cx(base, 'disabled:cursor-default disabled:opacity-60', className)
}

// "Traga o seu gosto" (#1512) and, for another Pessoa, "Traga o gosto de
// João" (#1538): every source the import reads.

export const BRING_TASTE = {
  title: (name: string, self: boolean) =>
    self ? 'Traga o seu gosto' : `Traga o gosto de ${name}`,
  text: (name: string, self: boolean) =>
    self
      ? 'Traga as notas e os filmes que você já viu de outro site: cada um entra direto no seu gosto.'
      : `Traga as notas e os filmes que ${name} já viu de outro site: cada um entra direto no gosto de ${name}.`,
  sources: (self: boolean) =>
    ({
      letterboxd: { name: 'Letterboxd', hint: 'o perfil ou o ZIP do export' },
      trakt: { name: 'Trakt', hint: 'a conta, o perfil ou o ZIP' },
      imdb: {
        name: 'IMDb',
        hint: self ? 'o CSV das suas notas' : 'o CSV das notas',
      },
      netflix: { name: 'Netflix', hint: 'o histórico de um perfil' },
      tvtime: {
        name: 'TV Time',
        hint: self ? 'o backup que você guardou' : 'o backup guardado',
      },
      simkl: { name: 'Simkl', hint: 'o ZIP do export' },
      csv: { name: 'Outro CSV', hint: 'uma planilha de qualquer lugar' },
    }) satisfies Record<ImportSource, { name: string; hint: string }>,
  sourcesLabel: 'De onde trazer',
  /** On Avaliar, the folded line over the sources (#1596). */
  fold: 'Trazer de outro site',
  /** On the home, under the sources: the rating mode is the button below. */
  orRate: 'Não usa nenhum desses? Dê nota ao que você já viu.',
  /** On Avaliar, above the grid. */
  orRateBelow: (name: string, self: boolean) =>
    self
      ? 'Não usa nenhum desses? Dê nota abaixo ao que você já viu.'
      : `Não usa nenhum desses? Dê nota abaixo ao que ${name} já viu.`,
  /** Once she has a Nota or an import: one discreet line. */
  line: (name: string, self: boolean) =>
    self
      ? 'Usa outro site de filmes? Dá para trazer o seu histórico de lá.'
      : `${name} usa outro site de filmes? Dá para trazer o histórico de lá.`,
  lineLink: 'Importar',
} as const

// Where each step of the setup guide stands, for the home (`home-parts.tsx`)
// and Meu gosto (`person.tsx`). Code, not a component: it stays out of the
// component files, as Fast Refresh needs.
//
// The guide shows two steps (#271): Meu gosto, done by `[rating_percentile]
// min_ratings` Notas (#923) or by an import, and the connector. The engine still keeps a third, the import,
// whose "done" already makes Meu gosto done; the screens leave it out.

/** What this file reads of a step (`SetupStepView`) and of the guide. */
type Step<K extends string = string> = {
  readonly step: K
  readonly done: boolean
  readonly skipped: boolean
}
type Setup<K extends string = string> = {
  readonly steps: readonly Step<K>[]
  /** Her Notas, counted as the Escala counts them (#923). */
  readonly ratings: number
}

/** A step the guide shows. */
export type GuideStep = Step<'taste' | 'connector'>

const shown = <K extends string>(step: Step<K>): step is Step<K> & GuideStep =>
  step.step === 'taste' || step.step === 'connector'

/** The steps the guide shows, in order. */
export const guideSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  setup.steps.filter(shown)

/** Done wins over skipped: a step she skipped and did anyway is done. */
export const setupState = (step: Step): 'done' | 'skipped' | 'pending' =>
  step.done ? 'done' : step.skipped ? 'skipped' : 'pending'

/** She has a Nota, or an import made Meu gosto done (#1109). */
export const hasNotas = (setup: Setup) =>
  setup.ratings > 0 || setup.steps.some((s) => s.step === 'taste' && s.done)

/** The steps the home shows: the connector waits for her Notas (#1109). */
export const homeSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  guideSteps(setup).filter((s) => s.step === 'taste' || hasNotas(setup))

/** Before her first Nota, with Meu gosto pending: the home is the guide
 * alone, with one call to action (#1109). */
export const isFirstVisit = (setup: Setup) =>
  !hasNotas(setup) &&
  homeSteps(setup).some(
    (s) => s.step === 'taste' && setupState(s) === 'pending',
  )

/** A step she skipped and has not done: Meu gosto resumes it from here
 * once the home has no guide. */
export const isSkipped = (step: Step) => setupState(step) === 'skipped'

const WEEKDAYS = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
]
const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
]

const DAY_MS = 86_400_000

/** The UTC midnight of "2026-11-21"; null when it is not a date. */
const utc = (iso: string) => {
  const [year, month, date] = iso.split('-').map(Number)
  if (!year || !month || !date) return null
  const when = Date.UTC(year, month - 1, date)
  return Number.isNaN(when) ? null : when
}

/** The Sessão's day from today: "Hoje", "Ontem", the weekday alone within
 * the week ("Sexta"), then "Sexta, 21 nov". Without today, the last; the
 * date itself when it is not one. */
const day = (iso: string, today: string | null) => {
  const when = utc(iso)
  if (when === null) return iso
  const now = today === null ? null : utc(today)
  const ago = now === null ? null : Math.round((now - when) / DAY_MS)
  const date = new Date(when)
  const weekday = WEEKDAYS[date.getUTCDay()] ?? ''
  if (ago === 0) return 'Hoje'
  if (ago === 1) return 'Ontem'
  if (ago !== null && ago > 1 && ago < 7) return weekday
  return `${weekday}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
}

/** "Você e Teo", "Você, Teo e Ana". */
const together = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const HOME = {
  request: 'Pedir filme',
  /** With tonight's Sessão on the page (#1417). */
  requestAnother: 'Pedir outra lista',
  ask: {
    title: 'O que vai ser hoje?',
    lead: 'Saem 5 filmes, cada um com o motivo de quem está na sala gostar dele.',
  },
  guide: {
    title: 'Para começar',
    firstPayoff:
      'Comece pelos filmes que você já viu: com as suas notas, cada filme que o filmes sugerir vem com o seu motivo.',
    state: { done: 'feito', skipped: 'pulado', pending: 'falta fazer' },
    skip: 'Pular',
    skipping: 'Pulando…',
    skipLabel: (name: string) => `Pular: ${name}`,
    resume: 'Retomar',
    close: 'Fechar',
    quick: 'Leva uns 2 minutos.',
    /** The one count and goal every screen says (#923). */
    counter: (n: number, goal: number) => `${Math.min(n, goal)} de ${goal}`,
    counterLabel: (n: number, goal: number) =>
      `${Math.min(n, goal)} de ${goal} Notas`,
    copied: 'Copiado',
    pasteIt: 'Copiado. Cole no Claude, em Conectores.',
    copyAddress: 'Copiar endereço',
    copyFailed: 'Não deu para copiar. Selecione o endereço e copie.',
    steps: {
      taste: {
        name: 'Meu gosto',
        title: 'Meu gosto: dê notas ou importe',
        text: 'Dê nota a filmes que você já viu, ou traga as suas notas do Letterboxd, do Trakt, do IMDb ou do Simkl.',
        rate: 'Dar notas',
        ratingMode: 'Avaliar o que já vi',
        import: 'Importar',
        /** The first visit's step, after her name (#1512). */
        bring: {
          title: BRING_TASTE.title('', true),
          text: BRING_TASTE.text('', true),
        },
      },
      connector: {
        name: 'Conector no Claude',
        title: 'Conector no Claude',
        text: 'Para pedir filme conversando com o Claude, também no celular.',
      },
    } satisfies Record<
      GuideStep['step'],
      { name: string; title: string; text: string; [action: string]: unknown }
    >,
    how: [
      'Abra o claude.ai no navegador (ou o app do computador) e vá em Configurações, Conectores.',
      'Escolha Adicionar conector personalizado e cole o endereço.',
      'Entre com a sua conta Google. Depois o conector aparece também no app do Claude no celular.',
    ],
    auto: 'Este passo se marca sozinho quando o Claude entrar com o seu e-mail.',
  },
  latest: {
    title: 'Última Sessão',
    /** Its title on the night it was opened: nothing to tell yet (#936). */
    tonight: 'Sessão de hoje',
    when: (date: string, today: string | null, names: readonly string[]) =>
      `${day(date, today)} · ${together(names)}`,
    you: 'Você',
    films: 'Filmes da Sessão',
    open: 'Falta contar como foi',
    openText: 'Viram algum? Conte qual e o que cada um achou.',
    feedback: 'Contar como foi',
    chosen: (title: string | null) =>
      title === null ? 'Viram um filme fora do Catálogo' : `Viram ${title}`,
    nothing: 'Não viram nada',
    back: 'Voltar para a Sessão',
    /** The counted Sessão's way to its page (#1459). */
    see: 'Ver a Sessão',
    /** The counted Sessão's lines, one per Presente (#1459). */
    reactions: 'O que cada um achou',
    again: 'Refazer com:',
    againWhat: (names: readonly string[], constraints: readonly string[]) =>
      [together(names), ...constraints].join(', '),
    none: 'Sua primeira Sessão aparece aqui.',
  },
} as const

export const SHELVES = {
  loading: 'Separando os filmes…',
  /** Why the home has no shelf yet (#1042): her Notas, toward the one
   * goal of `[rating_percentile] min_ratings` (#923). */
  fewTitle: 'Suas Prateleiras',
  few: (ratings: number | null, needed: number | null) =>
    needed === null
      ? 'As Prateleiras com filmes para você aparecem quando você der mais Notas.'
      : ratings === null || ratings >= needed
        ? `As Prateleiras com filmes para você aparecem com ${needed} Notas suas.`
        : `As Prateleiras com filmes para você aparecem com ${needed} Notas suas. Faltam ${needed - ratings}.`,
  rate: 'Dar notas',
  /** Without the script the streamed shelves never show (#1280): the
   * home again, with them drawn by the server. */
  noScript: 'Sem JavaScript, as Prateleiras chegam numa página só.',
  noScriptLink: 'Ver as Prateleiras',
  /** No shelf came, though she has Notas enough: the engine could not
   * rank them now (the log says why). */
  none: 'As Prateleiras não vieram agora. Tente de novo daqui a pouco.',
  /** The way to a shelf's own page (#1479): beside the arrows, and the
   * card the row ends in. */
  seeAll: 'Ver todos',
  seeAllLabel: (title: string) => `Ver todos de ${title}`,
  seeAllCount: (total: number) => `${total} filmes`,
  /** For the screen reader while the row brings more. */
  loadingMore: 'Trazendo mais filmes…',
}

/** The shelf's own page (#1479). */
export const SHELF_PAGE = {
  back: 'Hoje',
  lead: (total: number) =>
    total === 1
      ? '1 filme, na ordem do seu gosto.'
      : `${total} filmes, na ordem do seu gosto.`,
  grid: (title: string) => `Filmes de ${title}`,
  pages: {
    more: 'Mais filmes',
    loading: 'Trazendo mais filmes…',
    failed: 'Não deu para trazer mais filmes.',
    retry: 'Tentar de novo',
  },
  unknown: {
    title: 'Esta Prateleira não está aqui hoje',
    lead: 'As Prateleiras de Clima mudam com as suas Sessões. As de hoje estão em Hoje.',
    home: 'Ver as Prateleiras',
  },
}

/** "domingo", "ontem", "sexta, 21 nov": the day inside a sentence, where
 * Portuguese writes it in lower case (#1298). */
const midDay = (date: string, today: string | null) => {
  const said = day(date, today)
  return said.charAt(0).toLowerCase() + said.slice(1)
}

export const STALE_SESSIONS = {
  label: 'Sessões para contar',
  title: (film: string | null, date: string, today: string | null) =>
    `Como foi ${film ?? `a Sessão de ${midDay(date, today)}`}?`,
  text: 'Viram algum filme? Contar ajuda a acertar nas próximas. Se não viram, a Sessão sai, e o gosto que ela gravou fica.',
  feedback: 'Contar como foi',
  nothing: 'Não vimos nada: excluir a Sessão',
  deleting: 'Excluindo…',
  /** Pedir filme's thin line (#1655): Hoje has the cards. */
  line: {
    count: (n: number) => `${n} Sessões para contar.`,
    tell: 'Contar',
    all: 'Ver',
  },
} as const

// The Galeria's editorial shelves (#658): each a label and the filters it
// opens the Galeria with. The Galeria's row (`gallery-shelves.tsx`) and
// Explorar's landing (#992) list them.

/** The shelves, in the row's order; the top rated's label says its size
 * (`top`). Explorar's landing lists them too (#992). */
export const shelvesOf = (top: string) =>
  [
    { label: 'Palma de Ouro', search: { premio: 'Q179808' } },
    { label: 'Criterion', search: { curadoria: 'Q1204187' } },
    { label: 'Oscar de melhor filme', search: { premio: 'Q102427' } },
    { label: top, search: { maior_nota: 'sim', ordem: 'nota' } },
  ] as const satisfies ReadonlyArray<{
    label: string
    search: GallerySearch
  }>
