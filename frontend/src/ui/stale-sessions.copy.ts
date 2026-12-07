import { day } from './home.copy'

export const STALE_SESSIONS = {
  label: 'Sessões para contar',
  title: (film: string | null, date: string, today: string | null) =>
    `Como foi ${film ?? `a Sessão de ${day(date, today)}`}?`,
  text: 'Viram algum filme? Contar ajuda a acertar nas próximas.',
  feedback: 'Contar como foi',
  nothing: 'Não vimos nada',
  deleting: 'Salvando…',
} as const
