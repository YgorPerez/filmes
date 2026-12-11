// The Galeria's rating mode's words (#569).

import { ratingText } from './ds/nota'

const notes = (n: number) => (n === 1 ? '1 nota' : `${n} notas`)

/** "seu" when the Dono rates for herself; for another Pessoa, a neutral
 * "no gosto" (#941), as people say it (#1364). */
const tasteOf = (self: boolean) => (self ? 'no seu gosto' : 'no gosto')

export const GALLERY_RATING = {
  title: 'Dar notas',
  /** The shelf that opens the Sagas picker (#1508). */
  sagas: 'Sagas',
  /** The grid's lead, whatever the filters and the order (#1558). */
  lead: 'Escolha uma capa e dê a nota.',
  /** The Sagas shelf's lead (#1558). */
  sagasLead: 'Escolha uma saga e marque o que você viu.',
  /** Only where there is a keyboard, and not at a phone's width (#922, #968). */
  keys: 'No teclado, as teclas 1 a 9 dão a nota, e o 0 dá 10.',
  /** Whose taste, for another Pessoa; her own page is just "Dar notas"
   * (#1558): "Avaliando o seu gosto" read as a judgment of her taste. */
  as: (name: string, self: boolean) => (self ? null : `Avaliando como ${name}`),
  /** The count and the goal as every screen says them (#923): the written
   * Notas, and apart the ones that wait for Pronto (#968). */
  progress: (rated: number, needed: number, self: boolean, waiting = 0) =>
    (rated >= needed
      ? `${notes(rated)}: já dá para acertar ${tasteOf(self)}`
      : `Mais ${notes(needed - rated)} e a gente começa a acertar`) +
    (waiting > 0 ? `. ${notes(waiting)} esperando o Pronto` : ''),
  strip: (title: string) => `Nota de ${title}`,
  /** Before the film's title in the strip's heading, for the screen
   * reader: the dialog's name is the heading, "Nota de <título>" (#1600). */
  stripLead: 'Nota de',
  ratingOf: (n: number) => `Nota ${n}`,
  /** A cover's own form, without the script, when the Dono rates for
   * another Pessoa (#1280). */
  plain: { choose: 'Escolha', save: 'Gravar' },
  notSeen: 'Não vi',
  close: 'Fechar',
  /** The mark on a poster with something in the draft, as the Galeria
   * writes a Já vi (#1035). */
  marked: (value: number | 'seen') =>
    value === 'seen' ? 'Já vi' : `Já vi · ${ratingText(value)}`,
  /** What waits for Pronto: not written yet (#968). */
  pending: (ratings: number, seen: number, saga = 0) => {
    const draft =
      seen === 0
        ? ratings === 0
          ? null
          : `${notes(ratings)} a gravar`
        : `${notes(ratings)} · ${seen} ${seen === 1 ? 'vista' : 'vistas'} sem nota, a gravar`
    // The opened saga's films wait for its own Gravar (#1513).
    const sagaText =
      saga === 0
        ? null
        : `${saga === 1 ? '1 filme' : `${saga} filmes`} da saga a gravar`
    if (draft === null) return sagaText ?? 'Nenhuma nota a gravar'
    return sagaText === null ? draft : `${draft} · ${sagaText}`
  },
  done: 'Pronto',
  /** What Pronto saved, counted as the bar counts it (#1420): the Notas,
   * and apart the films seen without one. */
  written: (ratings: number, seen = 0) => {
    const saved =
      ratings === 0
        ? ''
        : `${notes(ratings)} ${ratings === 1 ? 'salva' : 'salvas'}`
    const seenText = `${seen === 1 ? '1 filme visto' : `${seen} filmes vistos`} sem nota`
    if (seen === 0) return `${saved}.`
    if (ratings === 0) return `${seenText} ${seen === 1 ? 'salvo' : 'salvos'}.`
    return `${saved} e ${seenText}.`
  },
  leave:
    'As notas ainda não foram salvas. Só o Pronto salva. Sair mesmo assim?',
  refusals: {
    pedido: 'Não deu para salvar. As notas chegaram incompletas.',
    alvo: 'Um dos filmes não está no Catálogo. Nada foi salvo.',
    dono: 'Esta Pessoa é Dono e avalia os filmes pela própria conta.',
    pessoa: 'Essa Pessoa não existe mais.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  },
  unavailable: 'Não deu para abrir os filmes agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
  empty: 'Nenhum filme a avaliar com esses filtros.',
  /** A Pessoa with no birth year (#1222): open above the grid (#1278),
   * and "Não é criança" shuts it for an adult guest. */
  ageAsk: {
    summary: (name: string) => `${name} é criança?`,
    lead: (name: string) =>
      `Diga o ano em que ${name} nasceu, e os filmes daqui começam pelos da idade dela. Toda Sessão com ${name} também.`,
    notChild: (name: string) => `${name} não é criança`,
  },
} as const
