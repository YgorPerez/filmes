import type { MyTasteTab } from '#/content/my-taste-tabs'

// The words of Meu gosto's tabs (#926).
export const MY_TASTE_TABS_COPY = {
  label: 'Partes de Meu gosto',
  tabs: {
    gosto: 'Gosto',
    disse: 'O que você disse',
    dados: 'Dados',
    avisos: 'Avisos',
    conta: 'Conta',
  } satisfies Record<MyTasteTab, string>,
} as const
