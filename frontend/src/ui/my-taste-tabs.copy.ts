import type { MyTasteTab } from '#/content/my-taste-tabs'

// The words of Meu gosto's tabs (#926).
export const MY_TASTE_TABS_COPY = {
  label: 'Partes de Meu gosto',
  tabs: {
    gosto: 'Gosto',
    // "O que você disse" (#1300), short enough for the five tabs to fit a
    // 390px phone.
    disse: 'Você disse',
    dados: 'Dados',
    avisos: 'Avisos',
    conta: 'Conta',
  } satisfies Record<MyTasteTab, string>,
} as const
