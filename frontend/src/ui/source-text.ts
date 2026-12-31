import { MONTHS } from './dates'

// Where an Evidência, a Nota or a Declarado came from, in her words (#1044): the person page's and the film page's
// (#1087) "Fonte".

/** The Fonte the engine stores for the app itself (its Lista do Finder,
 * #564): "filmes", or "filmes, por <slug>"; the screen says Finder (#1806). */
const APP_SOURCE = /^filmes(?=$|, por )/

const SESSION_SOURCE =
  /^(?:cartaz|Sessão|Feedback da Sessão) (\d{4})-(\d{2})-(\d{2})[^,]*/

/** A Cartaz, a Sessão or its Feedback by its day ("Sessão de 23 nov"),
 * not its id, and the rest as it is: the Cartaz's lines keep
 * ", repassado por você" (#1088). */
export function sessionSourceText(source: string): string {
  return source.replace(
    SESSION_SOURCE,
    (_, _year: string, month: string, day: string) =>
      `Sessão de ${Number(day)} ${MONTHS[Number(month) - 1] ?? month}`,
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
  return source
    .replace(APP_SOURCE, 'Finder')
    .replace(/, repassad[oa] pel[oa] Dono$/, '')
}

/** An import of hers, as the engine names it ("Letterboxd de Ana"). */
const OWN_IMPORT =
  /^(RSS do Letterboxd|Letterboxd|Trakt|IMDb|Simkl|TV Time|Netflix) de .+$/

const OWN_SERVICE: Readonly<Record<string, string>> = {
  'RSS do Letterboxd': 'RSS do seu Letterboxd',
  Netflix: 'sua Netflix',
}

/** The source of a line about her, on her own page (#1422): her own
 * import is "seu Letterboxd", never her name ("Letterboxd de Ana"). */
export function ownSourceText(source: string | null): string | null {
  const text = sourceText(source)
  if (text === null) return null
  const own = OWN_IMPORT.exec(text)
  if (!own) return text
  const service = own[1]!
  return OWN_SERVICE[service] ?? `seu ${service}`
}
