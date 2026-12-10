// The words of the Pessoas list (`/pessoas`) and its "Acrescentar Pessoa"
// form. A Pessoa's own page has hers in `person.copy.ts`.
import type { PersonCreateRefusal } from '#/content/person-create'
import type { PeopleRefusal } from '#/content/people-search'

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
