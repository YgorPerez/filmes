// "Por causa de" (#1116): the child Restrição a child among the Presentes
// turns on, which the Dono may turn off for the night.

export const PRESENT_CHILD_COPY = {
  /** The box: "Criança de 9 anos", or with a baby, only free films. */
  label: (age: number) =>
    age === 0 ? 'Com criança: só filmes livres' : `Criança de ${age} anos`,
  because: (name: string) =>
    `por causa de ${name}. Desmarque para hoje não ter limite de idade.`,
} as const
