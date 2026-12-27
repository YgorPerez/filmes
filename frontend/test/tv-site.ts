// A TV beside `profile-site.ts` or `casa-site.ts`: what it asks of `/api/tv/*`, and who confirms it (#4024, #4068).

import { householdTvs } from '@filmes/engine'
import { AS_BRUNO, CASA, ORIGIN, type site } from './profile-site'

export const LG =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/68.0.3440.106 Safari/537'
export const MARK = { 'x-finder-device': 'web-tv' }
type Site = Awaited<ReturnType<typeof site>>
export type Browser = Pick<
  ReturnType<Site['browser']>,
  'request' | 'keep' | 'jar'
>

export async function withTvs<S extends Site>(it: S) {
  const [{ serveTv, serveTvConfirmAction }, { tvPage }] = await Promise.all([
    import('#/platform/households'),
    import('#/platform/tv-page'),
  ])
  /** `browser` asks `/api/tv/<action>` with these headers, its cookies among them. */
  const ask = async (
    browser: Browser,
    action: string,
    headers: Record<string, string> = MARK,
    body: object = {},
    method = 'POST',
  ) => {
    const { headers: own } = browser.request('/')
    const sent = new Headers({ cookie: own.get('cookie')! })
    for (const name of ['origin', 'x-forwarded-for'])
      sent.set(name, own.get(name)!)
    for (const [name, value] of Object.entries(headers))
      if (value) sent.set(name, value)
      else sent.delete(name)
    const reply = await it.scope.withRequestScope(() =>
      serveTv(
        new Request(`${ORIGIN}/api/tv/${action}`, {
          method,
          headers: sent,
          ...(method === 'POST' && { body: JSON.stringify(body) }),
        }),
        action,
      ),
    )
    return browser.keep(reply)
  }
  const code = async (browser: Browser, agent = LG) =>
    (await (
      await ask(browser, 'codigo', { ...MARK, 'user-agent': agent })
    ).json()) as { code: string; pollToken: string }
  /** Vera confirms the code in her browser. */
  const approve = (
    typed: string,
    browser: Browser = it.vera,
    /** Null when it names none, as a browser of the Casa. */
    household: string | null = CASA,
  ) =>
    it.scope.withRequestScope(() => {
      const http = browser.request('/')
      return serveTvConfirmAction({
        http,
        headers: http.headers,
        data: { code: typed, household: household ?? undefined },
      } as Parameters<typeof serveTvConfirmAction>[0])
    })
  const collect = (browser: Browser, pollToken: string, headers = MARK) =>
    ask(browser, 'token', { ...headers, authorization: `Bearer ${pollToken}` })
  const pair = async (browser: Browser, agent?: string) => {
    const { code: shown, pollToken } = await code(browser, agent)
    await approve(shown)
    return collect(browser, pollToken)
  }
  const page = (browser: Browser, path: string) =>
    it.scope.withRequestScope(() => tvPage(browser.request(path)))
  const devices = () => it.fixture.ok(householdTvs(CASA), {}, AS_BRUNO)
  return { ...it, ask, code, approve, collect, pair, page, devices }
}
