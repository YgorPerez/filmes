import { day } from './home.copy'

/** "domingo", "ontem", "sexta, 21 nov": the day inside a sentence, where
 * Portuguese writes it in lower case (#1298). */
const midDay = (date: string, today: string | null) => {
  const said = day(date, today)
  return said.charAt(0).toLowerCase() + said.slice(1)
}

export const STALE_SESSIONS = {
  label: 'Sessões para contar',
  title: (film: string | null, date: string, today: string | null) =>
    `Como foi ${film ?? `a Sessão de ${midDay(date, today)}`}?`,
  text: 'Viram algum filme? Contar ajuda a acertar nas próximas. Se não viram, a Sessão sai, e o gosto que ela gravou fica.',
  feedback: 'Contar como foi',
  nothing: 'Não vimos nada: excluir a Sessão',
  deleting: 'Excluindo…',
  /** Pedir filme's thin line (#1655): Hoje has the cards. */
  line: {
    count: (n: number) => `${n} Sessões para contar.`,
    tell: 'Contar',
    all: 'Ver',
  },
} as const
