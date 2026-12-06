import type { JoinCodeRefusal } from '#/content/join-code'

/** "Tenho um código" on `/participar` (#646). */
export const JOIN_CODE = {
  title: 'Tenho um código',
  lead: 'Digite as 6 letras e números que aparecem embaixo do QR, no Cartaz de quem abriu a Sessão.',
  label: 'Código da Sessão',
  hint: 'maiúsculas ou minúsculas',
  enter: 'Entrar',
  entering: 'Entrando…',
  refusals: {
    contada: 'Esta Sessão já foi contada: o código não vale mais.',
    inexistente: 'Esse código não existe. Confira as letras no Cartaz.',
    espera: 'Muitos códigos errados. Espere um minuto e tente de novo.',
  } satisfies Record<JoinCodeRefusal, string>,
} as const
