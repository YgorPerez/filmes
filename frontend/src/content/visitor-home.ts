import { createServerFn } from '@tanstack/react-start'

/** Hoje's rows for a visitor (#2063, map #2059): Nos cinemas and the
 * Catálogo's most voted films by genre, nothing of a Pessoa, the same for
 * anyone who asks (`appVisitorHome`). Only `/`'s loader for a visitor
 * imports it, so a Dono's Hoje never loads it. */
export const readVisitorHome = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { appVisitorHome } = await import('#/platform/visitor-home')
    return appVisitorHome()
  },
)
