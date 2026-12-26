import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { OWNER_REQUIRED } from './required'

/** The faces the menu and the picker offer (#3678): of who signed in, whatever
 * profile is open, also with none. */
export const readProfileFaces = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { openableFaces } = await import('#/platform/owners')
    setResponseHeader('Cache-Control', 'private, no-store')
    const faces = await openableFaces(getRequest())
    if (!faces) throw new Error(OWNER_REQUIRED)
    return faces
  },
)
