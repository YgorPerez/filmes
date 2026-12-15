import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { Effect } from 'effect'
import { engineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Run.ts'
import {
  readHouseholdFile,
  readHouseholds,
  writeHousehold,
  type Household,
} from './Household.ts'
import { change, requester, visible } from './households.ts'

const denied = () =>
  engineError('invalid_usage', 'Confira o identificador e a senha da Casa.')
const identifierHash = (value: string) =>
  createHash('sha256').update(value.trim().toLowerCase()).digest('hex')
const derive = (password: string, salt: string) =>
  Effect.promise(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        scrypt(
          password,
          salt,
          32,
          { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
          (error, key) => (error ? reject(error) : resolve(key)),
        )
      }),
  )

const login = (h: Household) => {
  const saved = h.rest.get('household_login')
  if (typeof saved !== 'string') return null
  const [identifier, salt, hash] = saved.split('.')
  return identifier && salt && hash && /^[a-f0-9]{64}$/.test(hash)
    ? { identifier, salt, hash }
    : null
}

export const setHouseholdLogin = Effect.fnUntraced(function* (
  household: string,
  identifier: string,
  password: string,
) {
  if (
    !(yield* Owner) ||
    !/^[a-z0-9-]{4,48}$/i.test(identifier.trim()) ||
    password.trim().length < 12 ||
    password.length > 128
  )
    return yield* denied()
  yield* visible(household, yield* requester)
  const id = identifierHash(identifier)
  const salt = randomBytes(16).toString('hex')
  const hash = yield* derive(password, salt)
  yield* change(household, 'set login', (h) =>
    Effect.gen(function* () {
      if (
        (yield* readHouseholds).some(
          (other) => other.slug !== h.slug && login(other)?.identifier === id,
        )
      )
        return yield* denied()
      const rest = new Map(h.rest)
      rest.set('household_login', [id, salt, hash.toString('hex')].join('.'))
      yield* writeHousehold({ ...h, rest })
    }),
  )
})

// Only the server keeps this reference. A reset or a recreated Casa gets a fresh salt.
export interface HouseholdAccess {
  readonly household: string
  readonly revision: string
}

export const signInHousehold = Effect.fnUntraced(function* (
  identifier: string,
  password: string,
) {
  if (identifier.length > 64 || password.length > 128) return yield* denied()
  const id = identifierHash(identifier)
  const h = (yield* readHouseholds).find(
    (candidate) => login(candidate)?.identifier === id,
  )
  const saved = h && login(h)
  const actual = yield* derive(
    password,
    saved?.salt ?? randomBytes(16).toString('hex'),
  )
  if (!h || !saved || !timingSafeEqual(actual, Buffer.from(saved.hash, 'hex')))
    return yield* denied()
  return { household: h.slug, revision: saved.salt }
})

export const sharedHousehold = Effect.fnUntraced(function* (
  access: HouseholdAccess,
) {
  const h = yield* readHouseholdFile(access.household)
  if (!h || !access.revision || login(h)?.salt !== access.revision)
    return yield* denied()
  return h
})
