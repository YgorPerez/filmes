import { guestJoinInput } from '#/content/link-input'
import { quickReactionInput } from '#/content/billboard-input'
import { linkSagaInput } from '#/content/taste-inputs'
import { command } from '../../test/domain-command'
import { mutation } from '../../test/mutation'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  confirmTonight,
  makeEngine,
  readSession,
  recommendSession,
  sessionTonight,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import {
  ROOT,
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture'
import { zipOf } from '../../../packages/engine/test/imports/zip'
import {
  guestImportPath,
  guestImportPostPath as importPath,
  guestSagaPostPath,
} from '#/content/guest-link'
import {
  quickReactionTastePath,
  quickReactionTastePostPath,
} from '#/content/quick-reaction-address'
import {
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { guestImportAction, guestJoinAction } from './guest-link'
import {
  quickReactionAction,
  quickReactionImportAction,
  quickReactionLink,
  quickReactionPage,
} from './quick-reaction'
import { linkSagaAction, linkSagaCards, linkSagaFilms } from './link-sagas'
import { issueSessionLink, resolveSessionLink } from './session-link'

const ORIGIN = 'https://cinema.example'
const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

const post = (
  path: string,
  body: FormData | URLSearchParams,
  headers: Record<string, string> = SAME,
) =>
  mutation({
    search: new URL(path, ORIGIN).searchParams,
    headers,
    fields: body,
  })

async function linkSession(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  const session = opened.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const link = Object.fromEntries(new URL(url).searchParams) as {
    sessao: string
    chave: string
  }
  return { fixture, engine, database, session, link }
}

const joinAs = (
  setup: Awaited<ReturnType<typeof linkSession>>,
  fields: Record<string, string>,
  headers?: Record<string, string>,
) =>
  guestJoinAction(
    command(guestJoinInput, {
      fields: new URLSearchParams({ ...setup.link, ...fields }),
      headers: headers ?? SAME,
    }),
    setup.engine,
    setup.database,
    ORIGIN,
  )

type Setup = Awaited<ReturnType<typeof linkSession>>

/** A Session with its link, given to `body` and disposed after it. */
const withLink = (body: (setup: Setup) => Promise<void>) => async () => {
  const setup = await linkSession(useFixture())
  try {
    await body(setup)
  } finally {
    await setup.engine.dispose()
  }
}

test(
  '"Não estou na lista" makes her a Presente and opens her taste step first',
  withLink(async (setup) => {
    const { engine, database, session, link } = setup
    const joined = await joinAs(setup, { nome: 'Marina' })
    expect(joined.to).toBeDefined()
    // "Traga o seu gosto" before anything else (#1490).
    expect(joined.to).toBe(
      guestImportPath(session, link.chave, 'marina', { start: true }),
    )
    const view = await resolveSessionLink(
      sessionLinkSearch({ ...link, presente: 'marina' }),
      engine,
      database,
      null,
    )
    expect(view?.selected).toMatchObject({
      person: 'marina',
      name: 'Marina',
      guest: true,
    })
    expect(view?.version).toBe(2)
    expect(view?.questions).toBeGreaterThan(0)
  }),
)

test(
  'a name the link refuses goes back to the names with why',
  withLink(async (setup) => {
    const { session, link } = setup
    expect(
      (await joinAs(setup, { nome: 'Marina' }, { origin: 'https://x.example' }))
        .status,
    ).toBe(403)
    const names = sessionLinkPath(session, link.chave)
    for (const [nome, refusal] of [
      // Iara is in filmes, not in this Session.
      ['Iara', 'existe'],
      ['', 'nome'],
      ['x'.repeat(41), 'longo'],
    ] as const)
      expect((await joinAs(setup, { nome })).to).toBe(
        `${names}&entrada=${refusal}`,
      )
    // A Presente's name, any case, says whose (#1099).
    expect((await joinAs(setup, { nome: '  teo ' })).to).toBe(
      `${names}&entrada=presente&quem=teo`,
    )
    // A key that does not open the Session creates no one.
    const forged = await joinAs(setup, { nome: 'Rita', chave: 'x'.repeat(43) })
    expect(forged.to).toBe(sessionLinkPath(session, 'x'.repeat(43)))
  }),
)

const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

const olgaZip = () =>
  zipOf(
    readdirSync(OLGA)
      .filter((name) => name.endsWith('.csv'))
      .sort()
      .map((name) => [name, readFileSync(join(OLGA, name))] as const),
  )

const upload = (content: Uint8Array, name: string) => {
  const form = new FormData()
  form.set('acao', 'arquivo')
  form.set('arquivo', new File([Buffer.from(content)], name))
  return form
}

const OLGA_ZIP = 'letterboxd-olga-2026-11-20-utc.zip'

/** Olga joined by the link; `send` posts an import as `person`. */
const asGuest = (body: (setup: Setup, send: Send) => Promise<void>) =>
  withLink(async (setup) => {
    await joinAs(setup, { nome: 'Olga' })
    const { session, link, engine, database } = setup
    const send: Send = async (person, form) =>
      new URL(
        (
          await guestImportAction(
            post(importPath(session, link.chave, person), form),
            engine,
            database,
            ORIGIN,
          )
        ).to!,
        ORIGIN,
      )
    await body(setup, send)
  })

type Send = (person: string, form: FormData) => Promise<URL>

test(
  'the link imports nothing for someone the Dono invited',
  asGuest(async ({ session, link }, send) => {
    const teo = await send('teo', upload(olgaZip(), OLGA_ZIP))
    expect(`${teo.pathname}${teo.search}`).toBe(
      sessionLinkPath(session, link.chave, 'teo'),
    )
    const wrong = await send('olga', upload(new Uint8Array([1, 2]), 'a.zip'))
    expect(wrong.searchParams.get('erro')).toBe('origem')
  }),
)

test(
  'a guest brings her Letterboxd ZIP, the Session is redone and she goes back to her films',
  asGuest(async ({ fixture, session }, send) => {
    const done = await send('olga', upload(olgaZip(), OLGA_ZIP))
    expect(done.pathname).toBe('/participar')
    expect(done.searchParams.get('presente')).toBe('olga')
    expect(done.searchParams.get('trouxe')).toBe('novo')
    expect(Number(done.searchParams.get('notas'))).toBeGreaterThan(0)
    const front = (await fixture.ok(readSession(session))).frontmatter
    expect((front.get('versions') as unknown[]).length).toBe(2)
    const again = await send('olga', upload(olgaZip(), OLGA_ZIP))
    expect(again.searchParams.get('trouxe')).toBe('repetido')
  }),
)

test(
  'the link takes any file the Importar reads, and a refusal keeps the step (#1490)',
  asGuest(async ({ session, link, engine, database }, send) => {
    const imdb = readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))
    const done = await send('olga', upload(imdb, 'ratings.csv'))
    expect(done.pathname).toBe('/participar')
    expect(done.searchParams.get('trouxe')).toBe('novo')
    const refused = await guestImportAction(
      post(
        importPath(session, link.chave, 'olga', { start: true, from: 'outro' }),
        upload(new Uint8Array([1, 2]), 'a.csv'),
      ),
      engine,
      database,
      ORIGIN,
    )
    const step = new URL(refused.to!, ORIGIN)
    expect(step.pathname).toBe('/participar/importar')
    expect(step.searchParams.get('erro')).toBe('origem')
    expect(step.searchParams.get('inicio')).toBe('1')
    expect(step.searchParams.get('de')).toBe('outro')
  }),
)

/** Bruno confirms tonight's film and Olga gives it her Nota on Como foi:
 * that counts the night. Her Como foi key. */
async function ratedAfterTheNight({
  fixture,
  engine,
  database,
  session,
}: Setup) {
  const suggested = await fixture.ok(sessionTonight(session))
  await fixture.ok(
    confirmTonight({ session, film: suggested!.film }),
    {},
    { owner: 'bruno' },
  )
  const url = await quickReactionLink(session, 'olga', engine, database, ORIGIN)
  const chave = new URL(url!).searchParams.get('chave')!
  const body = new URLSearchParams({ chave, nota: '8' })
  await quickReactionAction(
    command(quickReactionInput, { fields: body, headers: SAME }),
    session,
    'olga',
    engine,
    database,
    ORIGIN,
  )
  return chave
}

test(
  'after the night, Como foi brings her Letterboxd and redoes nothing (#1356)',
  asGuest(async (setup) => {
    const { fixture, engine, database, session } = setup
    const chave = await ratedAfterTheNight(setup)
    const page = await quickReactionPage(
      { session, person: 'olga', chave },
      engine,
      database,
    )
    expect(page).toMatchObject({
      state: 'film',
      rating: 8,
      taste: quickReactionTastePath(session, 'olga', chave),
    })
    const versions = () =>
      fixture
        .ok(readSession(session))
        .then((s) => (s.frontmatter.get('versions') as unknown[]).length)
    const before = await versions()
    const sent = await quickReactionImportAction(
      post(
        quickReactionTastePostPath(session, 'olga', chave),
        upload(olgaZip(), OLGA_ZIP),
      ),
      session,
      'olga',
      engine,
      database,
      ORIGIN,
    )
    const done = new URL(sent.to!, ORIGIN)
    expect(done.pathname).toBe(`/como-foi/${session}/olga/gosto`)
    expect(done.searchParams.get('feito')).toBe('novo')
    expect(Number(done.searchParams.get('notas'))).toBeGreaterThan(0)
    expect(await versions()).toBe(before)
  }),
)

test(
  'a guest says she saw a Saga: recorded with its Fonte, the Session redone (#1490)',
  asGuest(async ({ fixture, session, link, engine, database }) => {
    const olga = sessionLinkSearch({ ...link, presente: 'olga' })
    const cards = await linkSagaCards(olga, null, engine, database)
    expect(cards?.map((c) => c.label)).toContain('Trilogia do Cais')
    // Only the link's guest reads them.
    const teo = sessionLinkSearch({ ...link, presente: 'teo' })
    expect(await linkSagaCards(teo, null, engine, database)).toBeNull()
    const cais = await linkSagaFilms(olga, 'Q9016501', engine, database)
    expect(cais?.films.map((f) => f.id)).toEqual([
      'tt9016501',
      'tt9016502',
      'tt9016503',
      'tt9016504',
    ])
    // The sheet shows each film's cover (#1513): a poster or none.
    expect(cais?.films.every((f) => f.poster !== undefined)).toBe(true)
    const form = new FormData()
    form.set('saga', 'Q9016501')
    form.append('filme', 'tt9016501')
    form.append('filme', 'tt9016502')
    form.set('nota-tt9016502', '8')
    const sent = await linkSagaAction(
      command(linkSagaInput, {
        headers: SAME,
        fields: form,
        search: new URL(guestSagaPostPath(session, link.chave, 'olga'), ORIGIN)
          .searchParams,
      }),
      engine,
      database,
      ORIGIN,
    )
    const back = new URL(sent.to!, ORIGIN)
    expect(back.pathname).toBe('/participar')
    expect(back.searchParams.get('trouxe')).toBe('saga')
    expect(back.searchParams.get('filmes')).toBe('2')
    expect(back.searchParams.get('notas')).toBe('1')
    const seen = await linkSagaFilms(olga, 'Q9016501', engine, database)
    expect(seen?.films.map((f) => f.seen)).toEqual([true, true, false, false])
    const front = (await fixture.ok(readSession(session))).frontmatter
    expect((front.get('versions') as unknown[]).length).toBe(2)
  }),
)
