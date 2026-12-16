import { randomBytes } from 'node:crypto'
import {
  accountLogin,
  accountIdByEmail,
  householdTvs,
  revokeTv,
  setHouseholdLogin,
  tvProfiles,
  type Engine,
} from '@filmes/engine'
import type {
  householdsFromEngine,
  membersOf,
  servicesOf,
  HouseholdPerson,
} from '#/platform/households'
import type { Owner } from '#/platform/owners'
import { serviceGroups, type AdminPage } from '@filmes/finder/administration'
import { parseHouseholdAction, householdPath } from '#/content/session-request'

const response = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'cache-control': 'private, no-store' },
  })
const forbidden = () => response({}, 403)
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string')

// One Casa and installation per approval. Neither pairing nor live controls
// know the proof. Consume it synchronously before awaiting any write.
type Administration = {
  household: string
  code: string
  proof: string
  expires: number
  owner?: Owner
  account?: string
}
const adminIdle = 5 * 60_000
const newProof = () => randomBytes(32).toString('base64url')

export function administration(
  now: () => number,
  port: typeof householdsFromEngine,
  serviceOptions: typeof servicesOf,
  members: typeof membersOf,
) {
  const sessions = new Map<string, Administration>()
  function adminChange(
    engine: Engine,
    household: string,
    owner: Owner,
    body: Record<string, unknown>,
  ) {
    const {
      action,
      identifier,
      password,
      device,
      person,
      services,
      service,
      key,
      name,
    } = body
    const as = { owner: owner.person }
    if (action === 'open') return async () => true
    if (
      action === 'login' &&
      typeof identifier === 'string' &&
      typeof password === 'string'
    )
      return async () =>
        (
          await engine.run(
            setHouseholdLogin(household, identifier, password),
            as,
          )
        ).exitCode === 0
    if (action === 'disconnect' && typeof device === 'string')
      return async () =>
        (await engine.run(revokeTv(household, device), as)).exitCode === 0
    if (
      typeof action !== 'string' ||
      (action === 'servicos' && !strings(services))
    )
      return null
    const change = parseHouseholdAction({
      action,
      name: typeof name === 'string' ? name : undefined,
      person: typeof person === 'string' ? person : undefined,
      services: strings(services) ? services : [],
      debridService: typeof service === 'string' ? [service] : [],
      key: typeof key === 'string' ? key : undefined,
    })
    if (typeof change === 'string' || change.kind === 'delete') return null
    return async () =>
      (await port(engine).act(household, change, owner)).exitCode === 0
  }

  async function adminPage(
    engine: Engine,
    entry: Administration,
    owner: Owner,
    id: string,
  ) {
    const data = port(engine)
    const { household } = entry
    const [found, people, services, tvs, debrid] = await Promise.all([
      data.read(household, owner),
      data.pickable(owner),
      data.services(),
      data.tvs(household, owner),
      data.debrid(household, owner),
    ])
    if (
      found.exitCode !== 0 ||
      people.exitCode !== 0 ||
      tvs.exitCode !== 0 ||
      !tvs.output.some((tv) => tv.id === id)
    )
      return null
    const h = found.output
    const options = serviceOptions(h, services)
    const { offered, unlisted } = serviceGroups(options)
    const label = ({ person, name, owner }: HouseholdPerson) => ({
      person,
      name,
      owner,
    })
    return {
      name: h.name,
      members: members(h, people.output).map(label),
      others: people.output
        .filter((p) => !h.members.includes(p.person))
        .map(label),
      devices: tvs.output.map((tv) => tv.id),
      chosen: options.chosen.map((s) => s.id),
      offered: [...unlisted, ...(offered ?? [])].map(({ id, name }) => ({
        id,
        name: name ?? 'Serviço ' + id,
      })),
      service: debrid.exitCode === 0 ? debrid.output?.service : undefined,
    } satisfies Omit<AdminPage, 'saved'>
  }

  function start(id: string, household: string) {
    for (const [key, entry] of sessions)
      if (entry.expires <= now()) sessions.delete(key)
    if (sessions.size >= 512 && !sessions.has(id)) return response({}, 429)
    const code = 'ADM-' + randomBytes(5).toString('hex').toUpperCase()
    const proof = newProof()
    sessions.set(id, { household, code, proof, expires: now() + adminIdle })
    return response({ code, proof })
  }
  async function approve(
    request: Request,
    engine: Engine,
    owner?: Owner | null,
  ) {
    if (!owner || request.headers.has('authorization')) return forbidden()
    const form = await request.formData().catch(() => null)
    const device = form?.get('device')
    if (typeof device !== 'string') return forbidden()
    const entry = sessions.get(device)
    const code = form?.get('code')
    if (
      !entry ||
      entry.household !== form?.get('household') ||
      typeof code !== 'string' ||
      code.trim().toUpperCase() !== entry.code
    )
      return forbidden()
    const account = await engine.run(accountIdByEmail(owner.email))
    if (account.exitCode !== 0 || !account.output) return forbidden()
    const login = await engine.run(accountLogin(account.output))
    if (login.exitCode !== 0 || login.output?.person !== owner.person)
      return forbidden()
    const devices = await engine.run(householdTvs(entry.household), {
      owner: owner.person,
    })
    if (
      devices.exitCode !== 0 ||
      !devices.output.some((tv) => tv.id === device) ||
      sessions.get(device) !== entry ||
      entry.owner ||
      entry.expires <= now()
    )
      return forbidden()
    entry.owner = owner
    entry.account = account.output
    entry.expires = now() + adminIdle
    return new Response(null, {
      status: 303,
      headers: {
        location: householdPath(entry.household) + '?feito=administracao#tvs',
        'cache-control': 'private, no-store',
      },
    })
  }
  async function run(
    engine: Engine,
    token: string,
    body: Record<string, unknown>,
  ) {
    const access = await engine.run(tvProfiles(token))
    if (access.exitCode !== 0) return forbidden()
    const { household, id, profiles } = access.output
    if (body.action === 'start') return start(id, household)
    const entry = sessions.get(id)
    if (
      !entry ||
      entry.household !== household ||
      entry.proof !== body.proof ||
      entry.expires <= now()
    )
      return forbidden()
    if (body.action === 'exit') {
      sessions.delete(id)
      return response({})
    }
    const { owner, account } = entry
    if (!account || !owner || !profiles.some((p) => p.person === owner.person))
      return forbidden()
    const authorized: Engine = {
      ...engine,
      run: (effect, options) => engine.run(effect, { ...options, account }),
    }
    const change = adminChange(authorized, household, owner, body)
    if (!change) return forbidden()
    entry.proof = newProof()
    entry.expires = now() + adminIdle
    const login = await engine.run(accountLogin(account))
    if (
      login.exitCode !== 0 ||
      login.output?.person !== owner.person ||
      sessions.get(id) !== entry ||
      entry.expires <= now()
    )
      return forbidden()
    const saved = await change()
    const page = await adminPage(authorized, entry, owner, id)
    if (!page || sessions.get(id) !== entry || entry.expires <= now())
      return forbidden()
    return response({ ...page, saved, proof: entry.proof })
  }
  return { approve, run }
}
