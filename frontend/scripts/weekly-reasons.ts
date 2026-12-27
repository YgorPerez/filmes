// Why a source of the weekly update of the Catálogo did not come, in words that
// may be public (#4075): its name and the kind of the failure. The engine
// updates in a container of code nobody may have read, so nothing it says goes
// out as it is: only what is in the lists here.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

/** The kinds the engine's `update` gives, whole or at the start of a text:
 * what matches is all that is said. */
const KINDS = [
  /^HTTP \d{3}$/,
  /^timed out$/,
  /^failed$/,
  // `ECONNRESET`, `UND_ERR_SOCKET`, `Z_DATA_ERROR`, `CERT_HAS_EXPIRED`.
  /^(?:E[A-Z0-9]{3,20}|[A-Z]{1,12}(?:_[A-Z]{1,12}){1,6})$/,
  /^sem conexão$/,
  /^sem chave de API$/,
  /^resposta vazia$/,
  /^resposta pequena demais \(\d+ de \d+ bytes\)$/,
  /^JSON inválido$/,
  /^UTF-8 inválido$/,
  /^cabeçalho inesperado$/,
  /^resultado SPARQL ausente ou incompleto$/,
  /^linha SPARQL sem os campos esperados/,
  /^lote de rótulos do Wikidata incompleto$/,
  /^a Wikipedia respondeu com um erro$/,
  /^Compressed file ended before the end-of-stream marker was reached$/,
  /^File is not a zip file$/,
  /^Bad CRC-32/,
]

/** What went first, before its own reason. */
const PREFIX = /^(?:(?:rótulos|QLever|WDQS): )*/

/** The kind of each failure in an engine's reason, such as
 * `QLever: HTTP 429; WDQS: timed out`. */
export const keptReason = (reason: string) =>
  reason
    .split('; ')
    .map((part) => {
      const prefix = PREFIX.exec(part)![0]
      const text = part.slice(prefix.length)
      const kind = KINDS.map((known) => known.exec(text)?.[0]).find(Boolean)
      return `${prefix}${kind ?? 'another reason'}`
    })
    .join('; ')

/** Which source ended the update and how, from the engine's answer; null when
 * it is not `update_failed`. `pinned` are the dumps the manifest names: a
 * source is said only when it is one of them. */
export function updateFailure(
  { error }: Record<string, unknown>,
  pinned: readonly string[],
): string | null {
  const { code, message } = (error ?? {}) as Record<string, unknown>
  if (code !== 'update_failed') return null
  const text = String(message)
  const uncopied =
    /^(\S+) não foi baixado \((.*)\), e (?:o catálogo não tem a cópia anterior|a cópia anterior não cobre os itens em uso)$/.exec(
      text,
    )
  const [, source = '', reason = ''] =
    uncopied ?? /^([^\s:]+): (.*)$/.exec(text) ?? []
  const name = pinned.some(
    (dump) => dump === source || dump.startsWith(`${source}.`),
  )
    ? source
    : 'a source the manifest does not name'
  const copy = uncopied ? ', with no last copy that serves' : ''
  return `${name} did not come (${keptReason(reason)})${copy}`
}
