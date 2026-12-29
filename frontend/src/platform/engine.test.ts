import { describe, expect, it } from 'vite-plus/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import {
  joinImported,
  readPeople,
  makeEngine,
  warmOtherHomes,
  type Engine,
  type Vars,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  appEngine,
  asRequestAccount,
  asSessionLink,
  engineReady,
  engineVars,
  reloadOnStart,
  warmOnStart,
  warmWhileServing,
} from './engine'
import { setRequestAccount, withRequestScope } from './server-env'
import { healthAnswer } from './operations'

describe('engine', () => {
  describe('engineVars', () => {
    it('points the engine at the login folder and the live database', () => {
      const vars = engineVars({
        FILMES_CONFIG: '/app/config',
        DATA_REPO_PATH: '/data/filmes-dados',
        FILMES_DATABASE: '/data/db/20261124-120000.sqlite',
        FILMES_DADOS: '/somewhere/else',
      })
      expect(vars).toMatchObject({
        FILMES_CONFIG: '/app/config',
        FILMES_DADOS: '/data/filmes-dados',
        FILMES_BANCO: '/data/db/20261124-120000.sqlite',
      })
    })

    it('leaves the database unset before the first publish', () => {
      const vars = engineVars({})
      expect(vars.FILMES_DADOS).toBe('/data/filmes-dados')
      expect(vars.FILMES_BANCO).toBeUndefined()
    })
  })

  describe('appEngine', () => {
    it('is one engine per process, which answers even when misconfigured', async () => {
      const engine = appEngine()
      expect(appEngine()).toBe(engine)
      const outcome = await engine.run(readPeople)
      // Its result depends on the shell's FILMES_*; it answers, never throws.
      expect(outcome).toHaveProperty('exitCode')
    })
  })

  describe('reloadOnStart', () => {
    it('reloads filmes-dados into the database before the app serves', async () => {
      const fixture = useFixture()
      // A Pessoa the VPS wrote after the database was built.
      writeFileSync(
        join(fixture.data, 'people', 'olga.md'),
        '---\nname: Olga\n---\n',
      )
      const engine = makeEngine(fixture.vars)
      const lines: string[] = []
      try {
        await reloadOnStart(engine, fixture.database, (line) =>
          lines.push(line),
        )
      } finally {
        await engine.dispose()
      }
      const db = new DatabaseSync(fixture.database, { readOnly: true })
      const olga = db
        .prepare("SELECT nome FROM pessoas WHERE slug = 'olga'")
        .get()
      db.close()
      expect(olga).toEqual({ nome: 'Olga' })
      expect(lines).toEqual([
        expect.stringMatching(
          /^engine: reloaded 7 Pessoas and 0 Sessions in \d+ms$/,
        ),
      ])
    })

    it('logs the engine error and still lets the app serve', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'none.sqlite')
      const engine = makeEngine({ ...fixture.vars, FILMES_BANCO: missing })
      const lines: string[] = []
      try {
        await reloadOnStart(engine, missing, (line) => lines.push(line))
      } finally {
        await engine.dispose()
      }
      expect(lines).toEqual([
        expect.stringMatching(/^engine: reload: missing_database: /),
      ])
    })

    it('has nothing to reload before the first db:publish', async () => {
      const lines: string[] = []
      await reloadOnStart(appEngine(), undefined, (line) => lines.push(line))
      expect(lines).toEqual([
        'engine: no FILMES_DATABASE yet, nothing to reload',
      ])
    })
  })

  describe('warmOnStart', () => {
    it('reads what the Galeria’s count reads, the seed grids, the tastes and the homes, and logs how long each took', async () => {
      const fixture = useFixture()
      const engine = makeEngine(fixture.vars)
      const lines: string[] = []
      try {
        await warmOnStart(
          engine,
          (line) => lines.push(line),
          async () => null,
        )
      } finally {
        await engine.dispose()
      }
      expect(lines).toEqual([
        expect.stringMatching(/^engine: warmed the Galeria in \d+ms$/),
        expect.stringMatching(/^engine: warmed \d+ seed grids in \d+ms$/),
        expect.stringMatching(/^engine: warmed [1-9]\d* tastes in \d+ms$/),
        expect.stringMatching(/^engine: warmed [1-5] homes in \d+ms$/),
        expect.stringMatching(/^engine: warmed the visitor's home in \d+ms$/),
      ])
    })

    it('logs the engine error and never rejects', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'none.sqlite')
      const engine = makeEngine({ ...fixture.vars, FILMES_BANCO: missing })
      const lines: string[] = []
      try {
        await warmOnStart(
          engine,
          (line) => lines.push(line),
          () => Promise.reject(new TypeError('not for the log')),
        )
      } finally {
        await engine.dispose()
      }
      expect(lines).toEqual([
        expect.stringMatching(/^engine: warm: missing_database: /),
        expect.stringMatching(/^engine: warm: missing_database: /),
        expect.stringMatching(/^engine: warm: missing_database: /),
        expect.stringMatching(/^engine: warm: missing_database: /),
        "engine: warm: the visitor's home: TypeError",
      ])
    })
  })

  describe('warmWhileServing', () => {
    it('joins the imported titles only once the other homes are made (#5179)', async () => {
      const asked: unknown[] = []
      const homes = Promise.withResolvers<void>()
      const engine: Engine = {
        run: async (effect) => {
          asked.push(effect)
          if (asked.length === 1) await homes.promise
          // What comes after the join is not of this test.
          if (asked.length > 1) await new Promise(() => {})
          return { exitCode: 0, output: 1 } as never
        },
        dispose: async () => {},
      }
      void warmWhileServing(engine, () => {})
      await setImmediate()
      expect(asked).toEqual([warmOtherHomes])
      homes.resolve()
      await setImmediate()
      expect(asked[1]).toBe(joinImported)
    })
  })

  describe('/saude while the engine warms up', () => {
    const answer = async (vars: Vars, warmed: boolean) => {
      const engine = makeEngine(vars)
      try {
        const response = await healthAnswer(engine, warmed)
        return { status: response.status, word: await response.text() }
      } finally {
        await engine.dispose()
      }
    }

    it('says aquecendo until the warm-up is over, so the swap keeps the old container', async () => {
      const fixture = useFixture()
      expect(await answer(fixture.vars, false)).toEqual({
        status: 503,
        word: 'aquecendo\n',
      })
      expect(await answer(fixture.vars, true)).toEqual({
        status: 200,
        word: 'ok\n',
      })
    })

    it('still names a database it cannot serve from while warming up', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'none.sqlite')
      expect(
        await answer({ ...fixture.vars, FILMES_BANCO: missing }, false),
      ).toEqual({ status: 503, word: 'sem-banco\n' })
    })
  })

  describe('engineReady', () => {
    it('reloads once per process', async () => {
      const ready = engineReady()
      expect(engineReady()).toBe(ready)
      await expect(ready).resolves.toBeUndefined()
    })
  })

  describe("the request's Conta (#516)", () => {
    /** An engine that answers with the options it was run with. */
    const echo: Engine = {
      run: async (_effect, options) =>
        ({ exitCode: 0, output: options }) as never,
      dispose: async () => {},
    }
    const optionsOf = async (engine: Engine) =>
      (await engine.run(readPeople)).output

    it('runs every operation of a request as the Conta its login found', async () => {
      const engine = asRequestAccount(echo)

      const seen = await withRequestScope(async () => {
        const before = await optionsOf(engine)
        setRequestAccount('conta-a')
        return [before, await optionsOf(engine)]
      })

      expect(seen).toEqual([undefined, { account: 'conta-a' }])
      expect(await optionsOf(engine)).toBeUndefined()
    })

    it('keeps one request’s Conta from another running at the same time', async () => {
      const engine = asRequestAccount(echo)
      const request = (account: string) =>
        withRequestScope(async () => {
          setRequestAccount(account)
          await Promise.resolve()
          return optionsOf(engine)
        })

      const [a, b] = await Promise.all([request('conta-a'), request('conta-b')])

      expect([a, b]).toEqual([{ account: 'conta-a' }, { account: 'conta-b' }])
    })

    it('runs the links seeing their Session, whoever is logged in', async () => {
      const engine = asSessionLink(echo)

      const seen = await withRequestScope(async () => {
        setRequestAccount('conta-a')
        return optionsOf(engine)
      })

      expect(seen).toEqual({ account: null })
    })

    it('runs the profile a paired device has open as hers alone', async () => {
      const engine = asSessionLink(echo)

      expect(
        (await engine.run(readPeople, { borrowed: 'bruno' })).output,
      ).toEqual({ borrowed: 'bruno' })
    })
  })
})
