// The JSON answers of the app's API (`/api/tv/*`, `/api/pessoal/*`): never kept by a cache, and the same 404 and 503
// for a view a builder could not give, whichever host asks. Server only.

/** A JSON answer no cache keeps. */
export const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

export const invalid = () => reply({ error: 'invalid_request' }, 400)
/** What does not exist, or what she may not see: the same answer. */
export const missing = () => reply({ error: 'not_found' }, 404)
export const unavailable = () => reply({ error: 'unavailable' }, 503)

/** A builder's `'unknown'` is the 404, its `null` (an engine that could not run) the 503; a view is no refusal. */
export const viewRefusal = (view: unknown) =>
  view === 'unknown' ? missing() : view === null ? unavailable() : null

/** A Lista's id. */
export const LIST_ID = /^[0-9a-f]{10}$/
