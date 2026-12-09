// "Por causa de" (#1116): the child Restrição a child among the Presentes
// turns on, which the Dono may turn off for the night.

export const PRESENT_CHILD_COPY = {
  /** The box: "Criança de 9 anos", or with a baby, only free films. */
  label: (age: number) =>
    age === 0 ? 'Com criança: só filmes livres' : `Criança de ${age} anos`,
  because: (name: string) =>
    `por causa de ${name}. Desmarque para hoje não ter limite de idade.`,
  /** Why the age is one less than this year's birthday gives (#1212). */
  born: (year: number, age: number) =>
    `Nasceu em ${year}: conta ${age} anos o ano todo, a idade que já fez com certeza, para não abrir uma classificação antes do aniversário.`,
  /** The Restrições' select while the box shows (#1212). */
  select: {
    label: 'Criança',
    other: 'Outra idade',
    otherHint: (name: string) => `no lugar da de ${name}`,
    boxAge: 'a da caixa de cima',
  },
} as const
