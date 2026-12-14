import { LIST_FILTERS } from './list-filter-groups'
import type { KeyboardEvent } from 'react'
import type { StepFlow } from './request-steps'

export const REQUEST_STEPS = {
  /** "Passo 3 de 12", over each question. */
  place: (n: number, of: number) => `Passo ${n} de ${of}`,
  summaryPlace: 'Resumo',
  back: 'Voltar',
  next: 'Continuar',
  /** The last step's way on: to the summary. */
  toSummary: 'Ver o resumo',
  /** Every step's way out: the defaults for the steps left. */
  now: 'Recomendar já',
  /** The summary's word for a step left as it was. */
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
      line: 'Clima',
    },
    /** Its lead is Só o que temos's, under that choice (#1645). */
    onde: {
      title: 'Onde vocês vão assistir?',
      line: 'Onde',
    },
    genero: {
      title: 'Gênero e época',
      lead: 'Só os filmes destes gêneros e destas décadas.',
      line: 'Gênero',
    },
    origem: {
      title: 'Origem e prêmios',
      lead: 'País, idioma, prêmios, listas, saga, compositor, estúdio e classificação.',
      line: 'Origem',
    },
    tags: {
      title: 'Algum subgênero ou tag?',
      lead: 'Uma tag puxa a lista; no "só", fica só ela.',
      line: 'Tags',
    },
    painel: {
      title: 'O Painel',
      lead: 'Cada régua empurra a ordem para um lado; não tira filme.',
      line: 'Painel',
    },
    grupo: {
      title: 'Como o grupo escolhe',
      lead: 'Quantos filmes, a Regra e a ordem das séries.',
      line: 'Grupo',
    },
    tempo: {
      title: 'Quanto tempo vocês têm?',
      lead: 'O filme mais longo que cabe na noite.',
      line: 'Tempo',
    },
    limites: {
      title: 'Algum limite?',
      lead: 'O que não pode entrar hoje, e por quê.',
      line: 'Limites',
    },
    parecido: {
      title: 'Parecido com um filme ou com alguém?',
      lead: 'Escolha um filme de que gostaram, ou um diretor ou ator.',
      line: 'Parecido',
    },
  },
  /** The Clima step's one list and its switch (#1580). */
  clima: {
    /** The step's lead, by what the Climas do now (#1645): a puxa only
     * orders; Só esses climas and nada de take films out. */
    lead: (sides: Readonly<Record<string, 'include' | 'exclude'>> = {}) => {
      const said = Object.values(sides)
      const only = said.includes('include')
      const none = said.includes('exclude')
      if (only)
        return none
          ? 'Fica só o filme desses climas, e sai o do "nada de".'
          : 'Fica só o filme desses climas; os outros saem.'
      return none
        ? 'Puxa a lista para esse lado; o "nada de" tira o filme.'
        : 'Puxa a lista para esse lado; não tira filme.'
    },
    chips: 'Climas',
    hint: 'Um toque puxa, outro é nada de, três voltam ao normal.',
    stateOf: (mood: string, state: 'include' | 'exclude') =>
      state === 'include' ? mood : `nada de ${mood}`,
    only: 'Só esses climas',
    onlyHint: (moods: readonly string[]) =>
      `Fica só o filme de ${moods.length <= 1 ? (moods[0] ?? '') : `${moods.slice(0, -1).join(', ')} ou ${moods.at(-1)}`}.`,
    /** The summary's line with the switch on: "só leve e pra rir". */
    onlyLine: (moods: readonly string[]) =>
      `só ${moods.length <= 1 ? (moods[0] ?? '') : `${moods.slice(0, -1).join(', ')} e ${moods.at(-1)}`}`,
  },
  /** The first step's ways to fill the rest at once. */
  shortcuts: {
    title: 'Ou vá direto',
    lead: 'Uma frase, um Programa ou uma Casa preenchem os passos.',
  },
  summary: {
    title: 'Resumo da noite',
    lead: 'Toque numa linha para mudar.',
    /** The fold of the steps left as they were (#1593). */
    more: (n: number) =>
      n === 1 ? 'Mais 1 sem escolha' : `Mais ${n} sem escolha`,
    /** Each line's button, for the screen reader. */
    change: (step: string, value: string) => `${step}: ${value}. Mudar`,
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
  /** "anos 90", "anos 2000": the Galeria's word too (#1556). */
  decade: LIST_FILTERS.decadeOf,
  rating: 'Nota no IMDb',
  /** The Galeria's filters of the steps (#1531). */
  gallery: {
    offers: 'O que conta no serviço',
    offersHint:
      'Vale para os serviços escolhidos acima. Sem escolher, contam assinatura e grátis.',
    offerNames: {
      assinatura: 'Assinatura',
      gratis: 'Grátis ou com anúncios',
      aluguel: 'Aluguel',
      compra: 'Compra',
    },
    offersLine: (offers: readonly string[]) => {
      const words: Readonly<Record<string, string>> = {
        assinatura: 'assinatura',
        gratis: 'grátis',
        aluguel: 'aluguel',
        compra: 'compra',
      }
      const said = offers.map((offer) => words[offer] ?? offer)
      return `conta ${said.length <= 1 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} e ${said.at(-1)}`}`
    },
    topRated: 'Só os 250 de maior nota no IMDb',
    topRatedLine: 'os 250 de maior nota',
    ageRating: 'Classificação indicativa',
    ageRatingHint: 'Filme sem classificação fica de fora.',
    ageRatingAny: 'Tanto faz',
    ageRatingOf: (badge: string) =>
      badge === 'L' ? 'Livre' : `Até ${badge} anos`,
    ageRatingLine: (badge: string) =>
      badge === 'L' ? 'só livres' : `classificação até ${badge}`,
  },
} as const

/** Enter on a step goes on, never opens the Session: in the sentence it
 * reads it, and the searches keep their own Enter (#1480). */
export function stepEnter(flow: StepFlow) {
  return (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || flow.screen === 'resumo') return
    const target = event.target as HTMLElement
    if (!(target instanceof HTMLInputElement)) return
    if (target.name === 'buscar' || target.name === 'pessoa-nova') return
    if (target.getAttribute('role') === 'combobox') return
    event.preventDefault()
    if (target.name === 'pedido')
      target.form
        ?.querySelector<HTMLButtonElement>('button[name="ler"]')
        ?.click()
    else flow.next()
  }
}
