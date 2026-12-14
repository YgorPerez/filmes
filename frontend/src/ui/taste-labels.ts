import type { Bonus } from '@filmes/engine'
import type { ChoiceDone, ChoiceRefusal } from '#/content/person-action'
import { HOME } from './session-actions'

/** Como o app escolhe (#1000): the screen's words. Each control has its
 * label and one short line that says what it does. */
export const CHOICE = {
  title: 'Como o app escolhe',
  titleOf: (name: string) => `Como o app escolhe para ${name}`,
  lead: 'Os números que o app usa para escolher para você. Numa Sessão com outras pessoas, vale a nota mínima mais alta entre vocês e a média dos pontos a favor do filme; o peso de cada ligação vale só para o seu gosto.',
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
    lead: 'Quanto conta ter algo em comum com o que você deu nota alta. Numa Sessão, cada um pesa o próprio gosto do seu jeito. Ao mudar um, você vê o que muda no seu top 10 antes de salvar.',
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

// Meu gosto's part of the setup guide (#222): the connector's address, and
// the steps she skipped, which the home stops offering once no step is
// missing.
export const MY_START = {
  resume: HOME.guide.resume,
  copyAddress: HOME.guide.copyAddress,
  connector: {
    title: HOME.guide.steps.connector.title,
    lead: HOME.guide.steps.connector.text,
    state: { done: 'conectado', pending: 'falta conectar' },
    pending: HOME.guide.auto,
    done: 'O Claude já entra com o seu e-mail. Em outro aparelho, ponha o mesmo endereço.',
  },
  skipped: {
    title: 'Passos pulados',
    lead: 'Você os deixou para depois no guia do Início. Retome daqui.',
  },
} as const

export const NEVER_AGAIN = {
  label: 'Nunca mais',
  /** Under the Cartaz's marks once she pressed it, where the Trocar it
   * turned on says why. */
  why: 'Trocar marcado: nunca mais pra você, em nenhuma Sessão',
  /** Under the Cartaz's toggle before the tap: it records a Veto. */
  before: 'Grava um Veto: o filme não volta pra você em nenhuma Sessão.',
  /** Under the button of the film sheet. */
  hint: 'Tira o filme da noite e ele não volta pra você em nenhuma Sessão.',
} as const

// "Idade" (#1116): a child's birth year on her page, for who cares for her.

export const PERSON_CHILD_AGE = {
  title: 'Idade',
  /** With the year set, the page knows she is a child and says what it
   * does, with no "se" (#1296). */
  lead: (name: string, known: boolean) =>
    `${known ? `Toda Sessão com ${name} traz só filmes para a idade de ${name}.` : `Se ${name} for criança, diga o ano em que nasceu, e toda Sessão com ${name} traz só filmes para a idade.`} Numa noite, você pode tirar o limite. Só quem cuida de ${name} vê isto.`,
  label: 'Ano em que nasceu',
  hint: 'Com 4 algarismos, como 2016. Até o aniversário, conta um ano a menos.',
  age: (name: string, age: number) =>
    age === 0
      ? `Para o filmes, ${name} tem menos de 1 ano: só filmes livres.`
      : `Para o filmes, ${name} tem ${age} ${age === 1 ? 'ano' : 'anos'}.`,
  grown: (name: string) =>
    `${name} já tem 18 anos ou mais: a Sessão não limita a idade.`,
  save: 'Salvar',
  saving: 'Salvando…',
  remove: 'Tirar a idade',
} as const

// The words of the Compatibilidade on the Pessoa page (#403): how close
// each other Pessoa rates the films both rated, and the films where they
// agree and diverge most, each Nota on the 1 to 10 of the Já vi.

/** "8,5", and "9" for a whole Nota (#1098). */
const nota = (n: number) =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export const COMPATIBILITY = {
  title: 'Compatibilidade',
  /** `name` null: her own page, in the second person (#972). */
  lead: (name: string | null) =>
    name === null
      ? 'O quanto você concorda com cada Pessoa nos filmes com nota dos dois lados, cada nota lida na escala de quem a deu.'
      : `O quanto ${name} concorda com cada Pessoa nos filmes com nota dos dois lados, cada nota lida na escala de quem a deu.`,
  /** No Pessoa shares the minimum of films with her; `name` null on her
   * own page. */
  none: (name: string | null, minShared: number) =>
    name === null
      ? `A compatibilidade aparece quando alguém der nota a ${minShared} filmes que você também avaliou.`
      : `A compatibilidade aparece quando alguém der nota a ${minShared} filmes que ${name} também avaliou.`,
  /** Her own name in the Notas line, on her own page. */
  you: 'Você',
  /** The agreement, 0 to 1, as a whole percentage. */
  agreement: (value: number) => `${Math.round(value * 100)}% de acordo`,
  shared: (n: number) =>
    n === 1 ? '1 filme em comum' : `${n} filmes em comum`,
  /** The link to the two side by side (#622). */
  compare: 'Comparar',
  compareLabel: (name: string) => `Comparar com ${name}`,
  /** The fold of one Pessoa's films (#1364). */
  films: 'Onde concordam e discordam',
  /** The fold of the Pessoas past the first five (#1364). */
  seeAll: (n: number) => `Ver todos (${n.toLocaleString('pt-BR')})`,
  agree: 'Concordam em',
  diverge: 'Discordam em',
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Each one's Nota, 1 to 10, as Brazil writes it: "Bruno 9 · Quim 8,5". */
  ratings: (name: string, mine: number, other: string, theirs: number) =>
    `${name} ${nota(mine)} · ${other} ${nota(theirs)}`,
} as const

// "Seu nome" (#926): Meu gosto's Conta and the Guia de início.

export const PERSON_NAME = {
  title: 'Seu nome',
  lead: 'As Sessões, o Cartaz, o seu Perfil e as suas importações mostram este nome. O endereço do Perfil não muda.',
  guide: 'Como quer ser chamado?',
  guideLead:
    'Veio da sua conta Google. As Sessões e o Cartaz mostram este nome.',
  label: 'Nome',
  save: 'Salvar nome',
  saving: 'Salvando…',
  saved: 'Nome salvo.',
} as const
