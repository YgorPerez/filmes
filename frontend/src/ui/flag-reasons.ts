import {
  type ModerationNotice,
  type ModerationRefusal,
  FLAG_REASON_LABELS,
  FLAG_REASONS,
} from '#/content/moderation-form'

// The words of Moderação (#604, map #459): Denunciar and Bloquear on a
// Perfil, Bloqueados in Meu gosto, the admins' Denúncias in Operações and
// the notice of what an admin hid.

export const MODERATION = {
  flag: {
    open: 'Denunciar',
    title: (subject: string) => `Denunciar ${subject}?`,
    lead: 'Os admins do filmes leem a denúncia e decidem se o item sai do ar. Quem você denunciou não sabe que foi você.',
    reason: 'Motivo',
    text: 'O que aconteceu',
    textHint: 'Obrigatório com o motivo "Outro". Até 1.000 letras.',
    send: 'Enviar denúncia',
    sending: 'Enviando…',
    cancel: 'Cancelar',
  },
  block: {
    open: 'Bloquear',
    title: (name: string) => `Bloquear ${name}?`,
    lead: (name: string) =>
      `Você e ${name} deixam de ver o Perfil, o Histórico e as Listas um do outro, e quem seguia quem deixa de seguir. Para desbloquear, vá em Amigos, Bloqueados. O Seguir não volta.`,
    confirm: 'Bloquear',
    sending: 'Salvando…',
  },
  hide: {
    open: 'Ocultar',
    title: (subject: string) => `Ocultar ${subject}?`,
    lead: 'Some para todos, menos para quem escreveu, que vê um aviso com o motivo, e para os admins. As denúncias abertas sobre ele ficam resolvidas.',
    reason: 'Motivo, que quem escreveu vê',
    confirm: 'Ocultar',
    sending: 'Salvando…',
  },
  blocked: {
    title: 'Bloqueados',
    lead: 'Quem você bloqueou não vê nada seu, e você não vê nada dessa pessoa.',
    none: 'Você não bloqueou ninguém.',
    noneHint: 'Para bloquear alguém, abra o Perfil da pessoa.',
    back: 'Amigos',
    unavailable: 'Não deu para ler quem você bloqueou agora.',
    since: (date: string) => `desde ${date}`,
    unblock: 'Desbloquear',
    unblockOf: (name: string) => `Desbloquear ${name}`,
    sending: 'Salvando…',
    count: (n: number) =>
      n === 0 ? 'Ninguém' : n === 1 ? '1 pessoa' : `${n} pessoas`,
  },
  queue: {
    title: 'Denúncias',
    lead: 'O que as Pessoas denunciaram, da mais antiga para a mais nova. Ocultar tira o item de todos, menos de quem o escreveu e dos admins.',
    none: 'Nenhuma denúncia aberta.',
    unavailable: 'Não deu para ler as denúncias agora.',
    by: (name: string, date: string) => `denunciado por ${name} em ${date}`,
    hide: 'Ocultar',
    keep: 'Manter',
    hideProfile: 'Ocultar perfil',
    sending: 'Salvando…',
  },
  hidden: {
    profile: (date: string, reason: string) =>
      `Um admin ocultou seu Perfil em ${date}: ${reason}. Só você e os admins o veem agora.`,
    profileForAdmin: (date: string, reason: string) =>
      `Perfil oculto por um admin em ${date}: ${reason}. Só a dona e os admins o veem.`,
  },
  notices: {
    denunciado: 'Denúncia enviada. Os admins vão olhar.',
    bloqueado: 'Perfil bloqueado.',
    desbloqueado: 'Perfil desbloqueado.',
    ocultado: 'Ocultado. A denúncia foi resolvida.',
    mantido: 'Denúncia dispensada. O item continua no ar.',
    'perfil-ocultado': 'Perfil ocultado, com tudo o que foi escrito nele.',
    'item-ocultado': 'Ocultado. Só quem escreveu e os admins o veem agora.',
  } satisfies Record<ModerationNotice, string>,
  refusals: {
    pedido: 'Não deu para fazer isso. Recarregue a página e tente de novo.',
    texto: 'Com o motivo "Outro", conte o que aconteceu, em até 1.000 letras.',
    sumiu:
      'Isso não está mais aqui. Saiu do ar, já foi decidido ou foi bloqueado.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar.',
  } satisfies Record<ModerationRefusal, string>,
} as const

/** What a target is and how the dialog names it, by its kind. */
const TARGET_KINDS: Readonly<
  Record<
    string,
    { label: (name: string) => string; subject: (name: string) => string }
  >
> = {
  profile: {
    label: (name) => `Perfil de ${name}`,
    subject: (name) => `o Perfil de ${name}`,
  },
  // A watch that was an entry of the Diário keeps its target (#1744).
  diary: {
    label: (name) => `Vez no Histórico de ${name}`,
    subject: (name) => `a vez no Histórico de ${name}`,
  },
  list: {
    label: (name) => `Lista de ${name}`,
    subject: (name) => `a Lista de ${name}`,
  },
  seen: {
    label: (name) => `Filme que ${name} viu`,
    subject: (name) => `o filme que ${name} viu`,
  },
  // An import day of her Histórico (#1747).
  imports: {
    label: (name) => `Dia de import de ${name}`,
    subject: (name) => `o dia de import de ${name}`,
  },
  comment: {
    label: (name) => `Comentário de ${name}`,
    subject: (name) => `o comentário de ${name}`,
  },
}

const kindOf = (target: string) => TARGET_KINDS[target.split(':')[0] ?? '']

/** "Perfil de Beto" for `profile:beto`, whose is Beto; the target itself
 * for a kind this page does not know yet. */
export const targetLabel = (target: string, ownerName: string) =>
  kindOf(target)?.label(ownerName) ?? target

/** "o Perfil de Beto", for the dialog's title. */
export const targetSubject = (target: string, ownerName: string) =>
  kindOf(target)?.subject(ownerName) ?? target

/** The reasons of a Denúncia, as the choices. */
export const REASON_OPTIONS = FLAG_REASONS.map((value) => ({
  value,
  label: FLAG_REASON_LABELS[value],
}))
