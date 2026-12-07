// "Excluir minha conta" (#606), in the words of research #590.

export const ACCOUNT_DELETION = {
  title: 'Excluir minha conta',
  link: 'Excluir minha conta',
  /** Its slip's stub on Meu gosto's Conta (#926). */
  zone: 'Zona de perigo',
  linkLead:
    'Apaga sua conta e seu gosto, sem volta. Antes de apagar, a página diz o que sai e o que fica por um tempo.',
  goesNow: 'Isto apaga agora, sem volta:',
  goes: [
    'sua conta e o login com o Google;',
    'seu gosto: Notas, Já vistos, Vetos, Declarados, diário, listas, curtidas, comentários e quem você segue;',
    'as Pessoas que só você cuida e as Sessões que só você vê;',
    'a conexão com o Trakt.',
  ],
  keptPeople: (names: string) => `As Pessoas que só você cuida: ${names}.`,
  others:
    'Nas Sessões de outras pessoas, você aparece como "Pessoa excluída", sem suas reações e votos.',
  staysTitle: 'O que fica por um tempo:',
  backupsLabel: 'Cópias de segurança:',
  backups: (date: string) =>
    ` seus dados continuam nas cópias de segurança do servidor até ${date}, quando a última cópia é apagada. Ninguém as usa, a não ser para recuperar o site depois de uma falha, e nesse caso sua exclusão é refeita antes de o site voltar.`,
  externalLabel: 'Cópia externa (GitHub):',
  external: ' sai na madrugada seguinte.',
  notOursTitle: 'O que não depende de nós:',
  trakt:
    'o que já foi enviado ao seu Trakt fica na sua conta de lá; apague em trakt.tv se quiser.',
  again:
    'Se entrar de novo com o mesmo Google, você começa uma conta nova, vazia.',
  confirm: (handle: string) => `Para confirmar, digite ${handle}`,
  submit: 'Excluir minha conta',
  cancel: 'Cancelar',
  errors: {
    handle: 'O que você digitou não é o seu nome de usuário. Nada foi apagado.',
    indisponivel:
      'Este servidor ainda não exclui contas. Nada foi apagado; tente de novo mais tarde.',
    falha:
      'Não deu para excluir a conta. Nada foi apagado; tente de novo daqui a pouco.',
  },
  unavailable:
    'Este servidor ainda não exclui contas: os dados ainda moram no histórico do git. Tente de novo depois da mudança para o banco.',
} as const
