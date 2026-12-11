// The words of Pedir filme step by step (#1480, map #1209): a question per
// screen, then the summary.

export const REQUEST_STEPS = {
  /** "Passo 3 de 7", over each question. */
  place: (n: number, of: number) => `Passo ${n} de ${of}`,
  summaryPlace: 'Resumo',
  back: 'Voltar',
  next: 'Continuar',
  /** The last step's way on: to the summary. */
  toSummary: 'Ver o resumo',
  /** Every step's way out: the defaults for the steps left. */
  now: 'Recomendar já',
  any: 'Tanto faz',
  /** The line on the step she stays on once a chip filled the steps
   * (#1504). */
  filled: {
    household: (name: string) =>
      `${name} preencheu os passos. Siga para conferir ou mudar.`,
    preset: (name: string) =>
      `O Programa ${name} preencheu os passos. Siga para conferir ou mudar.`,
  },
  steps: {
    quem: {
      title: 'Quem vai assistir?',
      lead: 'Você já está na lista. Toque em quem mais vem.',
      line: 'Quem',
    },
    tipo: {
      title: 'Filme ou série?',
      lead: 'A lista toda é de um tipo.',
      line: 'Tipo',
    },
    clima: {
      title: 'Qual o clima de hoje?',
      lead: 'Puxa a lista para esse lado; não tira filme.',
      line: 'Clima',
    },
    onde: {
      title: 'Onde vocês vão assistir?',
      lead: 'Só entram os filmes que esses serviços têm.',
      line: 'Onde',
    },
    tempo: {
      title: 'Quanto tempo vocês têm?',
      lead: 'O filme mais longo que cabe na noite.',
      line: 'Tempo',
    },
    limites: {
      title: 'Algum limite?',
      lead: 'O que não pode entrar hoje.',
      line: 'Limites',
    },
    parecido: {
      title: 'Parecido com um filme ou com alguém?',
      lead: 'Escolha um filme de que gostaram, ou um diretor ou ator.',
      line: 'Parecido',
    },
  },
  /** The first step's ways to fill the rest at once. */
  shortcuts: {
    title: 'Ou vá direto',
    lead: 'Uma frase, um Programa ou uma Casa preenchem os passos e levam ao resumo.',
  },
  summary: {
    title: 'Resumo da noite',
    lead: 'Toque numa linha para mudar.',
    /** Each line's button, for the screen reader. */
    change: (step: string, value: string) => `${step}: ${value}. Mudar`,
    fine: 'Ajuste fino',
    fineLead: 'As réguas do Painel, os filtros e o resto, se quiser.',
  },
  /** "Você, Iara e Teo". */
  people: (names: readonly string[]) =>
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`,
  you: 'Você',
  /** Só o que temos, by the services. */
  where: (services: readonly string[]) =>
    services.length === 0
      ? 'só no que vocês têm'
      : `só em ${services.join(', ')}`,
  withPeople: (n: number) =>
    n === 1 ? 'com 1 pessoa escolhida' : `com ${n} pessoas escolhidas`,
  decades: 'Década',
  exactYear: 'Ano exato',
  decade: (start: number) =>
    start < 2000 ? `anos ${String(start).slice(2)}` : `anos ${start}`,
  rating: 'Nota no IMDb',
} as const
