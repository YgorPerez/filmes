import type { JoinCodeRefusal } from '#/content/join-code'

/** "Tenho um código" on `/participar` (#646). */
export const JOIN_CODE = {
  title: 'Tenho um código',
  lead: 'Digite as 6 letras e números que quem abriu a Sessão vê no Cartaz, junto do QR. Maiúscula ou minúscula, tanto faz.',
  label: 'Código da Sessão',
  /** The code's alphabet leaves out the look-alikes (#646, #1357). */
  hint: 'Só letras e números, sem I, L, O, 0 ou 1.',
  enter: 'Entrar',
  entering: 'Entrando…',
  refusals: {
    contada: 'Esta Sessão já foi contada: o código não vale mais.',
    inexistente: 'Esse código não existe. Confira as letras no Cartaz.',
    espera: 'Muitos códigos errados. Espere um minuto e tente de novo.',
  } satisfies Record<JoinCodeRefusal, string>,
} as const
