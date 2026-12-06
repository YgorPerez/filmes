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
