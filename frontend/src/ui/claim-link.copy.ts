import type {
  ClaimKeeperNotice,
  ClaimKeeperRefusal,
  ClaimRefusal,
} from '#/content/claim-link-address'
import type { ClaimLinkClosed } from '@filmes/engine'
import { shortDate } from './dates'

/** The keeper's page (#521): hand a Pessoa over to her own account. */
export const CLAIM_KEEPER = {
  back: (name: string) => `Voltar para ${name}`,
  title: (name: string) => `Entregar ${name}`,
  lead: (name: string) =>
    `Um link para ${name} entrar com a própria conta Google e ficar com a Pessoa, as Notas e as Sessões. Você continua cuidando desta Pessoa.`,
  rules: 'O link vale uma vez, por 7 dias. Fazer outro desliga o anterior.',
  create: 'Criar link',
  createAgain: 'Criar outro link',
  creating: 'Criando…',
  live: (expiresOn: string) =>
    `Há um link ativo, que vence em ${shortDate(expiresOn)}.`,
  none: 'Nenhum link ativo.',
  revoke: 'Desligar o link',
  fresh: 'Mande este link só para quem vai entrar. Ele aparece só agora:',
  owner: (name: string) =>
    `${name} já entra com a própria conta. Não há o que entregar.`,
  unavailable:
    'Não deu para ler esta Pessoa agora. Tente de novo daqui a pouco.',
  notices: {
    criado: 'Link criado.',
    revogado: 'Link desligado. Quem o abrir vê que não vale mais.',
  } satisfies Record<ClaimKeeperNotice, string>,
  refusals: {
    pedido: 'Não entendi o pedido. Tente de novo.',
    dono: 'Esta Pessoa já entra com a própria conta.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  } satisfies Record<ClaimKeeperRefusal, string>,
} as const

/** The page the link opens. */
export const CLAIM_LANDING = {
  brand: 'filmes',
  title: (name: string) => `Você é ${name}?`,
  lead: (name: string) =>
    `Entre com a sua conta Google para ficar com a Pessoa ${name} no filmes. As Notas, os Vetos e as Sessões passam a ser seus.`,
  google: 'Entrar com Google',
  closedTitle: 'Este link não vale mais',
  closed: {
    unknown:
      'Este link está incompleto ou não existe. Peça um novo a quem o mandou.',
    used: 'Este link já foi usado. Se foi você, entre.',
    expired: 'Este link venceu. Peça um novo a quem o mandou.',
    revoked: 'Este link foi desligado. Peça um novo a quem o mandou.',
  } satisfies Record<ClaimLinkClosed, string>,
  enter: 'Entrar',
  refusals: {
    notas:
      'A sua conta já tem uma Pessoa com Notas, e cada conta fica com uma só. Entre com outra conta Google, ou avise quem mandou o link.',
    email:
      'Outra Pessoa do filmes já tem o e-mail desta conta Google. Entre com outra conta.',
  } satisfies Record<ClaimRefusal, string>,
  unavailable: 'Não deu para abrir o link agora. Tente de novo daqui a pouco.',
} as const
