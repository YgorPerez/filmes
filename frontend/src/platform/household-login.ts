import { randomBytes } from 'node:crypto'
import {
  setHouseholdLogin,
  signInHousehold,
  sharedProfiles,
  sharedShelves,
  type HouseholdAccess,
} from '@filmes/engine'
import { householdPath } from '#/content/session-request'
import { appEngine } from './engine'
import { identity } from './form-post'
import { attemptLimit, clientIpHash, readCookie } from './owners'

const attempts = attemptLimit({ max: 10, windowMs: 60_000, waitMs: 60_000 })
const cookie = 'finder_casa'
const lifetime = 86400
// Like pending TV pairings, these disappear on restart. No shared token is a Conta or TV token.
const sessions = new Map<string, { access: HouseholdAccess; expires: number }>()

function go(location: string, token?: string, secure = false) {
  const headers = new Headers({
    location,
    'cache-control': 'private, no-store',
  })
  if (token !== undefined)
    headers.set(
      'set-cookie',
      cookie +
        '=' +
        token +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        (token ? lifetime : 0) +
        (secure ? '; Secure' : ''),
    )
  return new Response(null, { status: 303, headers })
}

export async function serveHouseholdLogin(request: Request, action: string) {
  const { owner, origin } = await identity(request)
  if (
    !origin ||
    request.headers.get('origin') !== origin ||
    request.headers.has('authorization')
  )
    return new Response(null, { status: 403 })
  const secure = origin.startsWith('https:')
  const previous = readCookie(request, cookie)
  if (action === 'sair') {
    if (previous) sessions.delete(previous)
    return go('/entrar', '', secure)
  }
  if (action === 'salvar' ? !owner : action !== 'entrar' || owner)
    return new Response(null, { status: 403 })
  const now = Date.now()
  const client = clientIpHash(request)
  if (attempts.waiting(client, now)) return go('/perfis?erro=limite')
  const form = await request.formData().catch(() => null)
  const identifier = form?.get('identificador')
  const password = form?.get('senha')
  if (typeof identifier !== 'string' || typeof password !== 'string')
    return new Response(null, { status: 400 })
  if (owner) {
    const household = form?.get('casa')
    if (typeof household !== 'string' || !/^[a-z0-9-]+$/.test(household))
      return new Response(null, { status: 400 })
    const saved = await appEngine().run(
      setHouseholdLogin(household, identifier, password),
      { owner: owner.person },
    )
    return go(
      householdPath(household) +
        (saved.exitCode === 0 ? '?feito=acesso' : '?erro=acesso'),
    )
  }
  attempts.wrong(client, now)
  const result = await appEngine().run(signInHousehold(identifier, password))
  if (result.exitCode !== 0) return go('/perfis?erro=entrada')
  if (previous) sessions.delete(previous)
  for (const [id, entry] of sessions)
    if (entry.expires <= now) sessions.delete(id)
  const first = sessions.keys().next().value
  if (sessions.size >= 4096 && first) sessions.delete(first)
  const token = randomBytes(32).toString('base64url')
  sessions.set(token, { access: result.output, expires: now + lifetime * 1000 })
  return go('/perfis', token, secure)
}

export async function householdView(request: Request, person: string) {
  const entry = sessions.get(readCookie(request, cookie) ?? '')
  if (!entry || entry.expires <= Date.now()) return null
  const engine = appEngine()
  const profiles = await engine.run(sharedProfiles(entry.access))
  if (profiles.exitCode !== 0) return null
  const selected = profiles.output.profiles.find((p) => p.person === person)
  if (!selected)
    return {
      name: profiles.output.name,
      profiles: profiles.output.profiles,
      selected: null,
    }
  const result = await engine.run(sharedShelves(entry.access, person))
  if (result.exitCode !== 0) return null
  return {
    name: profiles.output.name,
    profiles: profiles.output.profiles,
    selected: { name: selected.name, shelves: result.output.shelves },
  }
}
