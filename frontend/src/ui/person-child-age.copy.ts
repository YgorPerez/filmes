// "Idade" (#1116): a child's birth year on her page, for who cares for her.

export const PERSON_CHILD_AGE = {
  title: 'Idade',
  /** With the year set, the page knows she is a child and says what it
   * does, with no "se" (#1296). */
  lead: (name: string, known: boolean) =>
    `${known ? `Toda Sessão com ${name} traz só filmes para a idade de ${name}.` : `Se ${name} for criança, diga o ano em que nasceu, e toda Sessão com ${name} traz só filmes para a idade.`} Numa noite, você pode tirar o limite. Só quem cuida de ${name} vê isto.`,
  label: 'Ano em que nasceu',
  hint: 'Com 4 algarismos, como 2016. O filmes conta a idade que ela já fez: antes do aniversário, um ano a menos.',
  age: (name: string, age: number) =>
    age === 0
      ? `Para o filmes, ${name} tem menos de 1 ano: só filmes livres.`
      : `Para o filmes, ${name} tem ${age} ${age === 1 ? 'ano' : 'anos'}.`,
  grown: (name: string) =>
    `${name} já tem 18 anos ou mais: a Sessão não limita a idade.`,
  save: 'Salvar',
  saving: 'Salvando…',
  remove: 'Tirar a idade',
} as const
