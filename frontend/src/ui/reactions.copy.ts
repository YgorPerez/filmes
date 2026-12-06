import type { ReactionAnswer } from '#/content/reaction-form'

// The words of Curtidas and Comentários públicos (#602).

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const REACTIONS = {
  title: 'Curtidas e comentários',
  hearts: (n: number) => count(n, 'curtida', 'curtidas'),
  heart: 'Curtir',
  hearted: 'Curtiu',
  heartBusy: 'Enviando…',
  signIn: 'Entre para curtir e comentar',
  comments: {
    title: 'Comentários',
    count: (n: number) => count(n, 'comentário', 'comentários'),
    empty: 'Nenhum comentário ainda.',
    more: 'Os mais novos ficam para a próxima: este mostra os 50 primeiros.',
    label: 'Seu comentário',
    hint: 'Até 2.000 letras. Qualquer pessoa que vê esta página o lê.',
    send: 'Comentar',
    sending: 'Comentando…',
    edited: 'editado',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o comentário de ${name}`,
    editTitle: 'Editar comentário',
    save: 'Salvar',
    saving: 'Salvando…',
    cancel: 'Cancelar',
    remove: 'Apagar',
    removeLabel: (name: string) => `Apagar o comentário de ${name}`,
    removeWarning: 'O comentário sai desta página para todo mundo.',
    removeSure: 'Apagar comentário',
    removing: 'Apagando…',
  },
  hidden: (on: string, reason: string) =>
    `Oculto pela moderação em ${on}${reason ? `: ${reason}` : ''}. Só quem escreveu e os admins veem.`,
  answers: {
    comentado: 'Comentário publicado.',
    editado: 'Comentário salvo.',
    apagado: 'Comentário apagado.',
    pedido: 'O comentário precisa de um texto, de até 2.000 letras.',
    alvo: 'Não está mais aqui: foi apagado, ficou privado ou saiu da sua vista.',
    conta: 'Só quem entrou com a própria Conta curte e comenta.',
    indisponivel: 'Não deu agora. Tente de novo daqui a pouco.',
    falha:
      'Não deu: o site está com um problema, e ele ficou registrado no log do servidor.',
  } satisfies Record<ReactionAnswer, string>,
} as const

/** The answers that say something went through. */
export const DONE_ANSWERS: ReadonlySet<ReactionAnswer> =
  new Set<ReactionAnswer>(['comentado', 'editado', 'apagado'])
