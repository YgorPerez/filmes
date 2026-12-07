// Meu gosto's "Avisos neste aparelho" (#582, map #457).

export const PUSH_SETTINGS = {
  title: 'Avisos neste aparelho',
  lead: 'No dia seguinte a uma Sessão, o filmes avisa no celular ou no computador para você dar a nota em 1 toque.',
  switch: 'Receber avisos neste aparelho',
  /** What the switch's line says of this browser. */
  state: {
    checking: 'Vendo se este aparelho recebe avisos…',
    on: 'Ligado. Este aparelho recebe os avisos.',
    off: 'Desligado neste aparelho.',
    busy: 'Salvando…',
    /** The server has no VAPID key: nothing to turn on yet (#922). */
    unready: 'Os avisos ainda não estão ligados no filmes.',
  },
  /** An iPhone or iPad in Safari: push only from the installed app. */
  install:
    'No iPhone, instale o filmes na tela de início primeiro. No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”, e abra o filmes por lá.',
  unsupported: 'Este navegador não recebe avisos.',
  denied:
    'Os avisos estão bloqueados neste navegador. Para desfazer, toque no cadeado ao lado do endereço, permita as notificações do filmes e recarregue a página.',
  failure: {
    off: 'Os avisos ainda não estão ligados no filmes.',
    failed: 'Não deu para mudar os avisos agora. Tente de novo daqui a pouco.',
  },
  unavailable: 'Não deu para ler os seus aparelhos agora.',
  devices: 'Seus aparelhos',
  none: 'Nenhum aparelho recebe avisos ainda.',
  here: 'este aparelho',
  since: (date: string) => `desde ${date}`,
  remove: 'Tirar',
  removeLabel: (device: string) => `Tirar ${device}`,
  kindsLabel: (device: string) => `Avisos de ${device}`,
  /** Each Aviso kind's name; a kind a later map adds needs its line. */
  kinds: {
    reminder: 'Lembrete do dia seguinte',
    invite: 'Convite para Sessão',
    arrival: 'Filme da lista chegou num serviço da Casa',
  } as Readonly<Record<string, string>>,
} as const
