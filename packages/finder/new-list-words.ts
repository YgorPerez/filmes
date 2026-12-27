// The form of a new Lista (#2986) in words. Início loads them with the sheet of a card, so they stay apart from
// what the Listas page's cards need (`list-card.ts`).

export const NEW_LIST = {
  /** The page's button, and the sheet it opens. */
  title: 'Nova Lista',
  field: 'Título',
  hint: 'Começa privada. Deixe pública quando estiver pronta.',
  submit: 'Criar Lista',
  missing: 'Dê um título à Lista.',
  failed: 'Não deu para criar a Lista. Tente de novo.',
  /** In the sheet of a card. */
  fromCard: 'Pôr numa nova Lista',
  /** What the form says there. */
  starts: (film: string) => `Começa privada, com ${film}.`,
  made: (title: string) => `Está na sua nova Lista “${title}”.`,
  back: 'Voltar',
} as const
