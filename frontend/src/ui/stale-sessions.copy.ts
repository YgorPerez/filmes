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
  text: 'Viram algum filme? Contar ajuda a acertar nas próximas.',
  feedback: 'Contar como foi',
  nothing: 'Não vimos nada',
  deleting: 'Salvando…',
} as const
