// The Session link's "Quer um lembrete amanhã" (#583, map #457).

export const PUSH_OFFER = {
  title: 'Quer um lembrete amanhã pra dar a nota?',
  lead: 'Amanhã chega um aviso neste aparelho: você dá a nota do filme em 1 toque.',
  yes: 'Quero',
  later: 'Agora não',
  busy: 'Um momento…',
  done: 'Pronto: amanhã chega o lembrete neste aparelho.',
  failure: {
    off: 'Os avisos ainda não estão ligados no filmes.',
    failed: 'Não deu para ligar o lembrete. Tente de novo.',
  },
} as const
