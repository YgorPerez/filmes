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
    /** The Notas that wait for Pronto, on the site (#3490). */
    ratings: (n: number) =>
      n === 1
        ? '1 nota sua ainda não foi salva.'
        : `${n} notas suas ainda não foram salvas.`,
    confirmRatings: 'Descartar o que não foi salvo e sair?',
    /** The browser did not let its database be read (#3491). */
    unread:
      'Não foi possível ler tudo o que este navegador guarda. Pode haver uma alteração sua que continua aqui depois de sair: ninguém mais a vê, e ela é enviada quando você entrar de novo neste navegador. Recarregar a página pode resolver.',
    anyway: 'Sair assim mesmo',
  },
} as const
