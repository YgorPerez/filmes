// Meu gosto's "Quem cuida de você" (#518): the Contas that kept her before
// she claimed her Pessoa.

export const KEEPERS = {
  title: (n: number) => `Quem cuida de você (${n})`,
  lead: 'Estas contas criaram ou cuidavam da sua Pessoa antes de você entrar. Elas veem e editam o seu gosto e as Sessões em que vocês estiveram juntos.',
  remove: 'Tirar',
  warning: (name: string) =>
    `${name} deixa de ver e editar a sua Pessoa e as suas Notas.`,
  confirm: (name: string) => `Tirar ${name}`,
  busy: 'Tirando…',
} as const
