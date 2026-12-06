// The Notas de conteúdo a screen loads when its section opens (#639): for a
// Dono, or for whoever holds the Session's link, never for anyone else, so
// the app is no open door to Does the Dog Die.
import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { RECORDED } from '../../../packages/engine/test/sources/support'
import { sessionLinkSearch } from '#/content/session-link-address'
import { contentNotesFor } from './content-notes'
import { issueSessionLink } from './session-link'

/** A fresh engine over recorded sources, Bruno's open Session and its
 * link's search; the engine disposed after `body`. */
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
    const engine = makeEngine({ ...fixture.vars, ...RECORDED })
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const opened = await fixture.ok(
        recommendSession({ attendees: ['bruno'], count: 3 }),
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
  'the Session link loads a film’s notes, as Does the Dog Die has them',
  withLink(async ({ engine, database, search }) => {
    // As Horas Lentas: "a dog dies" yes, "there are jump scares" no.
    const notes = await contentNotesFor(engine, 'tt9000104', {
      owner: false,
      link: search,
      database,
    })

    expect(notes?.source?.attribution).toBe('Powered by DoesTheDogDie.com')
    expect(notes?.notes[0]).toEqual({
      topic: 'a dog dies',
      label: 'um cachorro morre',
      state: 'yes',
      yes: 12,
      no: 2,
    })
  }),
)

test(
  'a link with the wrong key loads nothing; a Dono needs no link',
  withLink(async ({ engine, database, search }) => {
    const forged = { ...search, chave: 'x'.repeat(43) }

    const refused = await contentNotesFor(engine, 'tt9000104', {
      owner: false,
      link: forged,
      database,
    })
    const owner = await contentNotesFor(engine, 'tt9000104', {
      owner: true,
      link: null,
      database,
    })

    expect(refused).toBeNull()
    expect(owner?.notes[0]?.state).toBe('yes')
  }),
)

test(
  'a film out of the Catálogo loads nothing',
  withLink(async ({ engine, database }) => {
    const notes = await contentNotesFor(engine, 'tt0000000', {
      owner: true,
      link: null,
      database,
    })

    expect(notes).toBeNull()
  }),
)
