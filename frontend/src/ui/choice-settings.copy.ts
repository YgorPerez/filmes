import type { Bonus } from '@filmes/engine'
import type { ChoiceDone, ChoiceRefusal } from '#/content/choice-settings'

/** Como o app escolhe (#1000): the screen's words. Each control has its
 * label and one short line that says what it does. */
export const CHOICE = {
  title: 'Como o app escolhe',
  lead: 'Os números que o app usa para escolher para você. Numa Sessão com outras pessoas, vale a nota mínima mais alta entre vocês e a média dos pesos.',
  link: 'Como o app escolhe',
  linkLead: 'Nota mínima, votos e quanto pesa cada coisa.',
  unavailable:
    'Não deu para ler suas escolhas agora. Tente de novo daqui a pouco.',
  changed: (count: number) =>
    count === 0
      ? 'Tudo no padrão.'
      : count === 1
        ? 'Você mudou 1 coisa.'
        : `Você mudou ${count} coisas.`,
  minimums: {
    title: 'O mínimo para aparecer',
    lead: 'Abaixo disso, o filme ou a série nunca entra na lista.',
    film: 'Filmes',
    show: 'Séries',
    rating: 'Nota mínima no IMDb',
    ratingHint: 'Quem tem nota menor fica de fora.',
    votes: 'Votos mínimos no IMDb',
    votesHint:
      'Com poucos votos, a nota diz pouco e o título é pouco conhecido.',
    votesOption: (votes: string) => `${votes} votos`,
  },
  links: {
    title: 'O que liga um filme a outro',
    lead: 'Quanto conta ter algo em comum com o que você deu nota alta. Numa Sessão, vale a média dos pesos de quem está.',
    /** The same elos on Meu gosto's Ajustes (#1044), with the same steps:
     * which one wins, and the way there. */
    adjustments: {
      text: 'Os Ajustes de Meu gosto mexem nessas mesmas ligações, só no seu gosto, e valem em cima do peso daqui.',
      link: 'Ver os Ajustes',
    },
    labels: {
      director: ['Direção', 'Mesmo diretor ou diretora.'],
      writer: ['Roteiro', 'Mesmo roteirista.'],
      cast: ['Elenco', 'Mesmo ator ou atriz entre os principais.'],
      cinematography: ['Fotografia', 'Mesmo diretor de fotografia.'],
      producer: ['Produção', 'Mesmo produtor ou produtora.'],
      series: ['Série de filmes', 'Da mesma série, como uma trilogia.'],
      creator: ['Criação', 'Série de TV de quem criou outra que você gostou.'],
      genre: ['Gênero', 'Mesmo gênero dos filmes de que você gostou.'],
    } as Readonly<Record<string, readonly [string, string]>>,
  },
  bonuses: {
    title: 'O que conta a favor do filme',
    lead: 'Pontos que o filme ganha por ele mesmo, além do seu gosto.',
    labels: {
      imdb_rating: [
        'Nota do IMDb',
        'Quanto mais alta a nota, mais o filme sobe.',
      ],
      awards: ['Prêmios', 'Ganhou ou foi indicado a um prêmio como o Oscar.'],
      curated_lists: [
        'Listas de cinema',
        'Está na Criterion ou competiu em Cannes, Berlim ou Veneza.',
      ],
      critics: ['Crítica', 'A nota no Rotten Tomatoes e no Metacritic.'],
      era: [
        'Filme antigo',
        'Quanto desce o filme mais antigo do que vocês costumam ver.',
      ],
    } satisfies Readonly<Record<Bonus, readonly [string, string]>>,
  },
  /** The multiples of the default, by step (0, 0,5, 1, 1,5, 2). */
  weights: ['Não conta', 'Menos', 'Padrão', 'Mais', 'Bem mais'],
  /** A value off the steps (saved elsewhere), as the list shows it. */
  other: (value: string) => `Outro (${value})`,
  standard: (label: string) => `${label} (padrão)`,
  save: 'Salvar',
  reset: 'Voltar ao padrão',
  resetLead: 'Volta tudo aos números de hoje do app.',
} as const

export const CHOICE_DONE: Readonly<Record<ChoiceDone, string>> = {
  salvo: 'Salvo. A próxima lista já usa esses números.',
  padrao: 'Tudo voltou ao padrão.',
}

export const CHOICE_REFUSALS: Readonly<Record<ChoiceRefusal, string>> = {
  invalido: 'Algum valor não vale. Confira e salve de novo.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
}
