import { expect, test, vi } from 'vite-plus/test'
import { childBirthYearSet, type Engine } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  recordFailure,
  RECORDED,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support.ts'
import { pairedDevice, tvOwner } from '../../test/finder'
import * as engines from './engine'
import { appTitleBundle } from './film-page'
import { appTitleNews } from './lists'

// Notícias on a film's page (#3850): the site and the phone say the page has them, and read them when she comes near.
// The recorded articles are invented (`tests/fixture/gravacoes/guardian`).

const FRONTEIRA = 'tt9000401'
/** Free for all ages. */
const O_FAROL = 'tt9000101'

const withKey = async (fixture: Fixture, vars = {}) => {
  const device = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...RECORDED, ...vars },
  })
  vi.spyOn(engines, 'appEngine').mockReturnValue(device.engine)
  const titulo = async (person: string, part?: 'news', film = FRONTEIRA) => {
    const answer = await device.api('titulo', device.deviceToken, {
      person,
      film,
      ...(part && { part }),
    })
    return { status: answer.status, body: (await answer.json()) as unknown }
  }
  return { ...device, titulo }
}

const NEWEST = {
  headline: '‘We shot it in nine days’: Rui Tavares on Fronteira',
  byline: 'Ada Vale and Ben Ode',
  date: '2009-02-11',
  url: 'https://www.theguardian.com/film/2009/invented-2',
  photo: null,
}

test('the page of the site and of the phone has the section, and each reads the headlines on demand', async () => {
  const { titulo } = await withKey(useFixture())
  const { view } = await appTitleBundle(FRONTEIRA, null, false)
  expect(view?.news).toBe(true)
  const news = await appTitleNews(FRONTEIRA, null, BROWSER)
  expect(news).toHaveLength(3)
  expect(news?.[0]).toEqual(NEWEST)
  expect(((await titulo('bruno')).body as TitlePage).news).toBe(true)
  expect(await titulo('bruno', 'news')).toEqual({ status: 200, body: { news } })
})

const BROWSER =
  'Mozilla/5.0 (Linux; Android 14; CUBOT NOTE 50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

test('a crawler or a link preview never spends a request of the Guardian', async () => {
  const { engine } = await withKey(useFixture())
  const run = vi.spyOn(engine, 'run')
  for (const agent of [
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/143.0.0.0 Safari/537.36',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'WhatsApp/2.23.20.0',
    'TelegramBot (like TwitterBot)',
    '',
  ])
    expect(await appTitleNews(FRONTEIRA, null, agent)).toEqual([])
  expect(run).not.toHaveBeenCalled()
  expect(await appTitleNews(FRONTEIRA, null, BROWSER)).toHaveLength(3)
})

test('with no key the page is whole and has no section', async () => {
  await withKey(useFixture(), { FILMES_GUARDIAN_CHAVE: undefined })
  const { page, view } = await appTitleBundle(FRONTEIRA, null, false)
  expect(page).toMatchObject({ title: 'Fronteira' })
  expect(view).not.toHaveProperty('news')
  expect(await appTitleNews(FRONTEIRA, null, BROWSER)).toEqual([])
})

test('a Guardian that fails gives none, and no error', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  recordFailure(dir, 'guardian', FRONTEIRA, { motivo: 'HTTP 503', vezes: 9 })
  const { titulo } = await withKey(fixture, { FILMES_GRAVACOES: dir })
  expect(await titulo('bruno', 'news')).toEqual({
    status: 200,
    body: { news: [] },
  })
})

const childOf = async (engine: Engine, person: string, birthYear: number) => {
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const set = await engine.run(childBirthYearSet({ person, birthYear }), {
    owner: 'bruno',
    account: done.output.account,
  })
  expect(set.exitCode).toBe(0)
}

test('a child has the page without the section, on the site and on the phone', async () => {
  const { engine, titulo } = await withKey(useFixture())
  await childOf(engine, 'teo', 2013)
  const owner = { person: 'teo' } as Parameters<typeof appTitleBundle>[1]
  for (const film of [O_FAROL, FRONTEIRA]) {
    const { view } = await appTitleBundle(film, owner, false)
    expect(view).toBeTruthy()
    expect(view).not.toHaveProperty('news')
    expect(await appTitleNews(film, 'teo', BROWSER)).toEqual([])
  }
  const read = async (person: string) =>
    (await titulo(person, undefined, O_FAROL)).body
  expect(await read('bruno')).toHaveProperty('news', true)
  expect(await read('teo')).toMatchObject({ title: 'O Farol de Areia' })
  expect(await read('teo')).not.toHaveProperty('news')
  expect(await titulo('teo', 'news', O_FAROL)).toMatchObject({
    body: { news: [] },
  })
  // Over his limit, the title itself is not there.
  expect((await titulo('teo', 'news')).status).toBe(404)
})
