// The Galeria's rating mode's words (#569).

const notes = (n: number) => (n === 1 ? '1 nota' : `${n} notas`)

/** "seu" when the Dono rates for herself; for another Pessoa, a neutral "o gosto" (#941). */
const tasteOf = (self: boolean) => (self ? 'o seu gosto' : 'o gosto')

export const GALLERY_RATING = {
  title: 'Avaliar filmes',
  lead: 'Os filmes mais votados que ainda não foram vistos. Toque numa capa e dê a nota.',
  /** Only where there is a keyboard (#922). */
  keys: 'No teclado, as teclas 1 a 9 dão a nota, e o 0 dá 10.',
  as: (name: string, self: boolean) =>
    self ? 'Avaliando o seu gosto' : `Avaliando como ${name}`,
  /** The count and the goal as every screen says them (#923). */
  progress: (rated: number, needed: number, self: boolean) =>
    rated >= needed
      ? `${notes(rated)}: a régua já lê ${tasteOf(self)}`
      : `${rated} de ${needed} Notas para a régua ler ${tasteOf(self)}`,
  strip: (title: string) => `Nota de ${title}`,
  ratingOf: (n: number) => `Nota ${n}`,
  seen: 'Vi, sem nota',
  notSeen: 'Não vi',
  rewatch: 'Já vi, mas reveria',
  close: 'Fechar',
  /** The mark on a poster with something in the draft. */
  marked: (value: number | 'seen') =>
    value === 'seen' ? 'vi' : `nota ${value}`,
  pending: (ratings: number, seen: number) =>
    seen === 0
      ? notes(ratings)
      : `${notes(ratings)} · ${seen} ${seen === 1 ? 'vista' : 'vistas'} sem nota`,
  done: 'Pronto',
  written: (n: number) =>
    n === 1 ? '1 filme gravado.' : `${n} filmes gravados.`,
  leave: 'Sair sem gravar as notas?',
  refusals: {
    pedido: 'Não deu para gravar: as notas chegaram incompletas.',
    alvo: 'Um dos filmes não está no Catálogo. Nada foi gravado.',
    dono: 'Esta Pessoa é Dono: avalia os filmes pela própria conta.',
    pessoa: 'Não achamos essa Pessoa.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para gravar: algo deu errado do nosso lado.',
  },
  unavailable: 'Não deu para abrir os filmes agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
  empty: 'Nenhum filme a avaliar com esses filtros.',
} as const
