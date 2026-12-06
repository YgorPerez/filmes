// How a Nota prevista came about (#651), loaded when its line opens: a Dono
// asks for anyone; the Session's link only for the Presente it names, never
// for the Dono who opened it nor for anyone out of the Session.
import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { sessionLinkSearch } from '#/content/session-link-address'
import { breakdownFor } from './prediction-breakdown'
import { issueSessionLink } from './session-link'

const FILM = 'tt9000601'

/** Bruno's open Session with Teo, its link's search and a fresh engine,
 * disposed after `body`. */
const withLink =
  (
    body: (opened: {
      engine: ReturnType<typeof makeEngine>
      database: string
      search: ReturnType<typeof sessionLinkSearch>
    }) => Promise<void>,
  ) =>
  async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const opened = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const url = await issueSessionLink(
        opened.session.id,
        'bruno',
        engine,
        database,
        'https://cinema.example',
      )
      if (!url) throw new Error('Expected a Session link')
      const search = sessionLinkSearch(
        Object.fromEntries(new URL(url).searchParams),
      )
      await body({ engine, database, search })
    } finally {
      await engine.dispose()
    }
  }

test(
  'the link explains the Nota prevista of the Presente it names only',
  withLink(async ({ engine, database, search }) => {
    const asks = (person: string, presente: string | undefined) =>
      breakdownFor(engine, person, FILM, {
        owner: false,
        link: { ...search, presente },
        database,
      })

    expect((await asks('teo', 'teo'))?.person).toBe('teo')
    // Another Presente's, the opener's or someone out of the Session: no.
    expect(await asks('bruno', 'teo')).toBe(null)
    expect(await asks('bruno', 'bruno')).toBe(null)
    expect(await asks('iara', 'iara')).toBe(null)
    expect(
      await breakdownFor(engine, 'teo', FILM, {
        owner: false,
        link: { ...search, presente: 'teo', chave: 'x'.repeat(43) },
        database,
      }),
    ).toBe(null)
  }),
)

test(
  'a Dono needs no link; a film out of the Catálogo gives nothing',
  withLink(async ({ engine, database }) => {
    const dono = (film: string) =>
      breakdownFor(engine, 'bruno', film, { owner: true, link: null, database })

    expect(await dono(FILM)).toMatchObject({ person: 'bruno', film: FILM })
    expect(await dono('tt0000000')).toBe(null)
  }),
)
