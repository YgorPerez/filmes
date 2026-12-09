// The Perguntas par a par's words (#181, #275): the Presente's page on the
// Link da Sessão and the Dono's section on the Session's page.
export const PAIRWISE = {
  invite: 'Responder perguntas de gosto',
  title: 'Qual dos dois você gostou mais?',
  /** A Dona decides for herself whether her answers become taste: she is
   * not told someone else does (#1214). */
  lead: (owner: string | null, dona = false) =>
    dona
      ? 'Toque no filme que você gostou mais, se viu os dois.'
      : `Toque no filme que você gostou mais, se viu os dois. ${owner ?? 'Quem abriu a Sessão'} vê as respostas e decide se viram gosto.`,
  progress: (n: number, total: number) => `Pergunta ${n} de ${total}`,
  /** While her answer goes (#1037): the tap shows it was taken, so she
   * does not tap again on a pair that is leaving. */
  saving: 'Guardando…',
  canStop: 'Pode parar quando quiser.',
  skip: 'Não vi um dos dois',
  failed: 'Não deu para guardar essa resposta. Responda a pergunta abaixo.',
  doneTitle: 'Obrigado!',
  done: (owner: string | null, dona = false) =>
    dona
      ? 'Suas respostas foram guardadas.'
      : `${owner ?? 'Quem abriu a Sessão'} vê suas respostas e decide se viram gosto.`,
  noneTitle: 'Nenhuma pergunta agora',
  none: 'Não há perguntas para você agora.',
  unavailable:
    'Não deu para abrir as perguntas agora. Tente de novo daqui a pouco.',
  back: 'Voltar aos filmes',
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  owner: {
    /** In plain words (#966): what each one said, and whether it goes
     * into her taste. */
    title: 'O que responderam pelo link',
    lead: 'Cada um contou pelo link o que já viu e do que gosta. Gravar põe isso no gosto da pessoa, para as próximas listas; Descartar deixa de lado.',
    prefers: (chosen: string, other: string) => `Preferiu ${chosen} a ${other}`,
    saw: (film: string, liked: boolean) =>
      liked ? `Viu e gostou de ${film}` : `Viu e não gostou de ${film}`,
    record: (name: string) => `Gravar no gosto de ${name}`,
    discard: 'Descartar',
    sending: 'Salvando…',
  },
} as const
