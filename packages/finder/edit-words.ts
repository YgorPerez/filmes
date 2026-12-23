// The words of the changes kept on a device until it is online (`edits.ts`), on
// the site and the phone.

export const PENDING_EDITS = {
  synced: 'Alterações sincronizadas.',
  kept: 'Salvo neste aparelho',
  conflict: (current: string | undefined) =>
    `No servidor · ${current}. Substituir pela sua alteração?`,
  /** `conflict`: the server's changed too, and she picks one. */
  send: (conflict: boolean) =>
    conflict ? 'Usar minha alteração' : 'Enviar alteração',
  discard: (conflict: boolean) =>
    conflict ? 'Manter a do servidor' : 'Descartar',
  leave: {
    note: 'Para enviar e sair, conecte-se à internet. Trocar de perfil mantém suas alterações.',
    send: 'Enviar e sair',
    discard: 'Descartar e sair',
    confirm: 'Descartar suas alterações pendentes e sair?',
    final: 'Não é possível desfazer.',
  },
} as const
