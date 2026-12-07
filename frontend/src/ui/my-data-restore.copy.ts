// "Restaurar de um pacote" on Meu gosto (#642).
import type { RestoreRefusal } from '#/content/my-data-restore'

/** "1 Veto", "12 Já vistos": a count and its noun. */
const count = (one: string, many: string) => (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const MY_DATA_RESTORE = {
  title: 'Restaurar de um pacote',
  lead: 'Mande o ZIP de "Baixar meus dados", desta conta ou de outra, e veja antes o que entra no seu gosto. O que você já tem fica como está; nada é apagado.',
  file: {
    label: 'O ZIP de "Baixar meus dados"',
    wrongType: 'Escolha o arquivo .zip que "Baixar meus dados" baixou.',
    copy: {
      pick: 'Escolher o ZIP',
      none: 'Nenhum arquivo escolhido',
      change: 'Trocar o arquivo',
    },
  },
  preview: 'Ver o que entra',
  reading: 'Lendo o pacote…',
  previewTitle: 'O que entra no seu gosto',
  nothing: 'Nada novo: você já tem tudo o que o pacote traz.',
  fromOther: (from: string) =>
    `O pacote é de outra conta (a Pessoa "${from}"); o gosto dessa Pessoa entra no seu.`,
  kept: (n: number) =>
    n === 1
      ? '1 item que você já tem fica como está.'
      : `${n.toLocaleString('pt-BR')} itens que você já tem ficam como estão.`,
  ignored: (sessions: number, others: number) =>
    [
      sessions > 0
        ? `${count('Sessão', 'Sessões')(sessions)} do pacote não ${sessions === 1 ? 'volta' : 'voltam'} (têm outras pessoas).`
        : null,
      others > 0
        ? `${others.toLocaleString('pt-BR')} ${others === 1 ? 'arquivo' : 'arquivos'} de outras Pessoas, do Diário, das Listas, de quem você segue, das Casas e dos aparelhos não ${others === 1 ? 'volta' : 'voltam'}.`
        : null,
    ]
      .filter((line): line is string => line !== null)
      .join(' '),
  counts: {
    seen: count('Já visto (com ou sem nota)', 'Já vistos (com ou sem nota)'),
    imports: count('import de outro site', 'imports de outros sites'),
    stated: count('Declarado', 'Declarados'),
    watchlist: count('filme da sua lista', 'filmes da sua lista'),
    vetoes: count('Veto', 'Vetos'),
    adjustments: count('Ajuste', 'Ajustes'),
    groupPicks: count('Escolha de grupo', 'Escolhas de grupo'),
    programs: count('Programa', 'Programas'),
    episodes: count('episódio visto', 'episódios vistos'),
    favorites: count('Favorito', 'Favoritos'),
  },
  confirm: 'Restaurar',
  restoring: 'Restaurando…',
  cancel: 'Deixa pra lá',
  done: 'Pacote restaurado: o gosto dele já está no seu.',
  refusals: {
    'sem-arquivo': 'Escolha o ZIP antes de mandar.',
    'nao-e-pacote':
      'Esse arquivo não é um pacote de "Baixar meus dados". Mande o ZIP como ele foi baixado.',
    versao:
      'Esse pacote é de uma versão que o filmes não lê. Baixe os dados de novo e mande o arquivo novo.',
    'sem-conta':
      'Sua Pessoa ainda não tem uma conta: entre de novo com o Google e tente outra vez.',
    expirou:
      'O pacote mandado já não está aqui (passou meia hora). Mande o ZIP de novo.',
    falha: 'Não deu para restaurar o pacote. Nada foi gravado.',
    indisponivel:
      'Não deu para ler o pacote agora. Tente de novo daqui a pouco.',
  } satisfies Record<RestoreRefusal, string>,
} as const
