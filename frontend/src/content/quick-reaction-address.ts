// The Como foi [quickReaction] page's address (#581, map #457):
// `/como-foi/<sessao>/<pessoa>?chave=…`, where one Presente gives her Nota
// in one tap. Shared by the page and the server, so nothing here imports
// the engine.

export const quickReactionPath = (session: string, person: string) =>
  `/como-foi/${encodeURIComponent(session)}/${encodeURIComponent(person)}`

/** The page with its key, where the answer goes back to. */
export const quickReactionHome = (
  session: string,
  person: string,
  chave: string,
) => `${quickReactionPath(session, person)}?${new URLSearchParams({ chave })}`

/** The answer "Não vi": she watched nothing, and nothing is written. */
export const NOT_SEEN = 'nao-vi'

/** Como foi's page to bring her Letterboxd or Trakt (#1356): a guest's,
 * after the night too, on the same key. */
export const quickReactionTastePath = (
  session: string,
  person: string,
  chave: string,
) =>
  `${quickReactionPath(session, person)}/gosto?${new URLSearchParams({ chave })}`

/** Where that page's forms post: the key rides in the address, so the
 * server knows whose page to go back to before it reads the upload. */
export const quickReactionTastePostPath = (
  session: string,
  person: string,
  chave: string,
) =>
  `${quickReactionPath(session, person)}/gosto/enviar?${new URLSearchParams({ chave })}`
