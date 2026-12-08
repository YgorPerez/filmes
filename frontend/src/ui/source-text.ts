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

/** The source in her words, or null when it says nothing: a Cartaz, a
 * Sessão or its Feedback by its day ("Sessão de 23 nov"), not its id; the
 * form's own "conversa com o Dono" left out; "repassado pelo Dono" dropped
 * from the source it trails: on her own page the line is about her, and
 * the Dono who relayed it was never her (her own reaction is not relayed). */
export function sourceText(source: string | null): string | null {
  if (source === null || source === 'conversa com o Dono') return null
  const session =
    /^(?:cartaz|Sessão|Feedback da Sessão) (\d{4})-(\d{2})-(\d{2})/.exec(source)
  if (session)
    return `Sessão de ${Number(session[3])} ${SHORT_MONTHS[Number(session[2]) - 1] ?? session[2]}`
  return source.replace(/, repassad[oa] pel[oa] Dono$/, '')
}
