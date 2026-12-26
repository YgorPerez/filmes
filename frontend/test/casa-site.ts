// A browser that entered with the Casa's password (#3679), over the site of `profile-site.ts`.

import { setHouseholdLogin } from '@filmes/engine'
import { expect } from 'vite-plus/test'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { AS_BRUNO, CASA, ORIGIN, site } from './profile-site'

export const PASSWORD = 'uma senha da fixture'
const HTML = { accept: 'text/html' }

/** `site` with a browser in Bruno's Casa by its password (#3679). */
export async function casaSite(fixture: Fixture) {
  const it = await site(fixture)
  const { scope, owners } = it
  const casas = await import('#/platform/households')
  const password = (value: string) =>
    fixture.ok(setHouseholdLogin(CASA, 'sala-bruno', value), {}, AS_BRUNO)
  await password(PASSWORD)
  /** `browser`, once in the Casa. */
  const enters = async (browser: ReturnType<typeof it.browser>) => {
    const post = async (
      action: string,
      form: Record<string, string>,
      drawnFor?: string,
    ) =>
      browser.keep(
        await scope.withRequestScope(() =>
          casas.serveHouseholdLogin(
            browser.request('/api/casa/' + action, form, ORIGIN, {
              ...(drawnFor && { 'x-finder-profile': drawnFor }),
            }),
            action,
          ),
        ),
      )
    /** The Casa's own page, as an address of its own asks for it. */
    const page = (person: string, session = '') =>
      browser.asks((request) =>
        casas.goToProfiles(request, { person, session, mode: 'saved' }),
      )
    const entered = await post('entrar', {
      identificador: 'sala-bruno',
      senha: PASSWORD,
    })
    expect(entered.headers.get('location')).toBe('/perfis')
    return {
      ...browser,
      post,
      page,
      actor: () => browser.asks(owners.currentActor),
      /** Where the login's address leads. */
      login: async (path = '/entrar?voltar=%2Fdiario') => {
        const asked = browser.request(path, undefined, ORIGIN, HTML)
        const answer = await scope.withRequestScope(() =>
          owners.consentGate(asked),
        )
        return answer?.headers.get('location') ?? null
      },
    }
  }
  return {
    ...it,
    casas,
    password,
    enters,
    casa: await enters(it.browser()),
  }
}
