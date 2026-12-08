// Where an Evidência, a Nota or a Declarado came from, in her words
// (#1044): the person page's and the film page's (#1087) "Fonte".

const SHORT_MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const

const SESSION_SOURCE =
  /^(?:cartaz|Sessão|Feedback da Sessão) (\d{4})-(\d{2})-(\d{2})[^,]*/

/** A Cartaz, a Sessão or its Feedback by its day ("Sessão de 23 nov"),
 * not its id, and the rest as it is: the Cartaz's lines keep
 * ", repassado por você" (#1088). */
export function sessionSourceText(source: string): string {
  return source.replace(
    SESSION_SOURCE,
    (_, _year: string, month: string, day: string) =>
      `Sessão de ${Number(day)} ${SHORT_MONTHS[Number(month) - 1] ?? month}`,
  )
}

/** The source in her words, or null when it says nothing: a Cartaz, a
 * Sessão or its Feedback by its day ("Sessão de 23 nov"), not its id; the
 * form's own "conversa com o Dono" left out; "repassado pelo Dono" dropped
 * from the source it trails: on her own page the line is about her, and
 * the Dono who relayed it was never her (her own reaction is not relayed). */
export function sourceText(source: string | null): string | null {
  if (source === null || source === 'conversa com o Dono') return null
  const session = SESSION_SOURCE.exec(source)
  if (session) return sessionSourceText(session[0])
  return source.replace(/, repassad[oa] pel[oa] Dono$/, '')
}
