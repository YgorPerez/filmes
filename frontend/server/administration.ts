import { randomBytes } from 'node:crypto'
import {
  accountLogin,
  audioProfile,
  audioProfileSet,
  publicProfile,
  setProfilePin,
  setProfilePublic,
  setShowHistory,
  accountIdByEmail,
  tvAdministration,
  revokeTv,
  setHouseholdLogin,
  tvProfiles,
  type Engine,
} from '@filmes/engine'
import type {
  householdsFromEngine,
  householdMembers,
  servicesOf,
  HouseholdPerson,
} from '#/platform/households'
import type { Owner } from '#/platform/owners'
import type { AccountPage, AdminPage } from '@filmes/finder/administration'
import { serviceGroups } from '@filmes/finder/service-ids'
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
  personal?: string
  code: string
  proof: string
  expires: number
  approved?: NonNullable<Awaited<ReturnType<typeof authorize>>>
}
const adminIdle = 5 * 60_000
const newProof = () => randomBytes(32).toString('base64url')

function matches(entry: Administration, form: FormData | null, code: unknown) {
  return (
    entry.household === form?.get('household') &&
    (form.get('personal') ?? undefined) === entry.personal &&
    typeof code === 'string' &&
    code.trim().toUpperCase() === entry.code
  )
}

async function signedIn(engine: Engine, account: string, owner: Owner) {
  const login = await engine.run(accountLogin(account))
  return login.exitCode === 0 && login.output?.person === owner.person
}

async function authorize(
  engine: Engine,
  owner: Owner,
  household: string,
  id: string,
  active: () => boolean,
) {
  const found = await engine.run(accountIdByEmail(owner.email))
  if (found.exitCode !== 0 || !found.output) return null
  const account = found.output
  if (!(await signedIn(engine, account, owner))) return null
  const grant = await engine.run(
    tvAdministration(household, id, active, account),
    {
      owner: owner.person,
      account,
    },
  )
  if (grant.exitCode !== 0) return null
  const { bind, shared, profile, verify } = grant.output
  const authorized: Engine = {
    ...engine,
    run: (effect, options) => engine.run(bind(effect), { ...options, account }),
  }
  return { owner, account, authorized, shared, active, profile, verify }
}

function endsAccess(
  body: Record<string, unknown>,
  id: string,
  shared: boolean,
) {
  return (
    (body.action === 'disconnect' && body.device === id) ||
    (body.action === 'login' && shared)
  )
}

function adminChange(
  port: typeof householdsFromEngine,
  engine: Engine,
  household: string,
  owner: Owner,
  body: Record<string, unknown>,
) {
  const { action, identifier, password, device } = body
  const as = { owner: owner.person }
  if (action === 'open') return async () => true
  if (
    action === 'login' &&
    typeof identifier === 'string' &&
    typeof password === 'string'
  )
    return async () =>
      (await engine.run(setHouseholdLogin(household, identifier, password), as))
        .exitCode === 0
  if (action === 'disconnect' && typeof device === 'string')
    return async () =>
      (await engine.run(revokeTv(household, device), as)).exitCode === 0
  return householdChange(port(engine), household, owner, body)
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

function householdChange(
  data: ReturnType<typeof householdsFromEngine>,
  household: string,
  owner: Owner,
  body: Record<string, unknown>,
) {
  const { action, name, person, services, service, key } = body
  if (
    typeof action !== 'string' ||
    (action === 'servicos' && !strings(services))
  )
    return null
  const change = parseHouseholdAction({
    action,
    name: text(name),
    person: text(person),
    services: strings(services) ? services : [],
    debridService: typeof service === 'string' ? [service] : [],
    key: text(key),
  })
  if (typeof change === 'string' || change.kind === 'delete') return null
  return async () => (await data.act(household, change, owner)).exitCode === 0
}

async function adminPage(
  port: typeof householdsFromEngine,
  serviceOptions: typeof servicesOf,
  members: typeof householdMembers,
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
  const current = new Set(h.members)
  const label = ({ person, name, owner }: HouseholdPerson) => ({
    person,
    name,
    owner,
  })
  return {
    name: h.name,
    members: members(h, people.output).map(label),
    others: people.output.filter((p) => !current.has(p.person)).map(label),
    devices: tvs.output.map((tv) => tv.id),
    chosen: options.chosen.map((s) => s.id),
    offered: [...unlisted, ...(offered ?? [])].map(({ id, name }) => ({
      id,
      name: name ?? 'Serviço ' + id,
    })),
    service: debrid.exitCode === 0 ? debrid.output?.service : undefined,
  } satisfies Omit<AdminPage, 'saved'>
}

export function administration(
  now: () => number,
  port: typeof householdsFromEngine,
  serviceOptions: typeof servicesOf,
  members: typeof householdMembers,
) {
  const sessions = new Map<string, Administration>()
  const state = { now, sessions, port, serviceOptions, members }
  return {
    approve: (request: Request, engine: Engine, owner?: Owner | null) =>
      approve(state, request, engine, owner),
    run: (engine: Engine, token: string, body: Record<string, unknown>) =>
      run(state, engine, token, body),
  }
}

type State = {
  now: () => number
  sessions: Map<string, Administration>
  port: typeof householdsFromEngine
  serviceOptions: typeof servicesOf
  members: typeof householdMembers
}

function start(
  { sessions, now }: State,
  id: string,
  household: string,
  personal?: string,
) {
  for (const [key, entry] of sessions)
    if (entry.expires <= now()) sessions.delete(key)
  if (sessions.size >= 512 && !sessions.has(id)) return response({}, 429)
  const code =
    (personal ? 'EU-' : 'ADM-') + randomBytes(5).toString('hex').toUpperCase()
  const proof = newProof()
  sessions.set(id, {
    household,
    personal,
    code,
    proof,
    expires: now() + adminIdle,
  })
  return response({ code, proof })
}

function pending({ sessions, now }: State, form: FormData | null) {
  const device = form?.get('device')
  if (typeof device !== 'string') return null
  const entry = sessions.get(device)
  const code = form?.get('code')
  if (
    !entry ||
    !matches(entry, form, code) ||
    entry.approved ||
    entry.expires <= now()
  )
    return null
  const active = () => sessions.get(device) === entry && entry.expires > now()

  return { entry, device, active }
}

async function approve(
  state: State,
  request: Request,
  engine: Engine,
  owner?: Owner | null,
) {
  if (!owner || request.headers.has('authorization')) return forbidden()
  const form = await request.formData().catch(() => null)
  const attempt = pending(state, form)
  if (!attempt) return forbidden()
  const { entry, device, active } = attempt
  if (entry.personal && entry.personal !== owner.person) return forbidden()
  const approved = await authorize(
    engine,
    owner,
    entry.household,
    device,
    active,
  )
  if (!approved || !active() || entry.approved) return forbidden()
  entry.approved = approved
  entry.expires = state.now() + adminIdle
  return new Response(null, {
    status: 303,
    headers: {
      location: householdPath(entry.household) + '?feito=administracao#tvs',
      'cache-control': 'private, no-store',
    },
  })
}

function current(
  { sessions, now }: State,
  id: string,
  household: string,
  proof: unknown,
) {
  const entry = sessions.get(id)
  if (
    !entry ||
    entry.household !== household ||
    entry.proof !== proof ||
    entry.expires <= now()
  )
    return null
  return entry
}

async function run(
  state: State,
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) {
  const access = await engine.run(tvProfiles(token))
  if (access.exitCode !== 0) return forbidden()
  const { household, id, profiles } = access.output
  if (body.action === 'start') {
    if (body.personal === undefined) return start(state, id, household)
    const self = profiles.find((p) => p.person === body.personal)
    return self ? start(state, id, household, self.person) : forbidden()
  }
  const entry = current(state, id, household, body.proof)
  if (!entry) return forbidden()
  if (body.action === 'exit') {
    state.sessions.delete(id)
    return response({})
  }
  const approved = entry.approved
  if (!approved || !profiles.some((p) => p.person === approved.owner.person))
    return forbidden()
  return execute(state, engine, entry, approved, id, body)
}

async function execute(
  { port, members, serviceOptions, now, sessions }: State,
  engine: Engine,
  entry: Administration,
  approved: NonNullable<Administration['approved']>,
  id: string,
  body: Record<string, unknown>,
) {
  const { authorized, account, owner, shared, active } = approved
  const { household } = entry
  if (entry.personal) return personalChange(entry, approved, body, now)
  const change = adminChange(port, authorized, household, owner, body)
  if (!change) return forbidden()
  entry.proof = newProof()
  entry.expires = now() + adminIdle
  if (!(await signedIn(engine, account, owner)) || !active()) return forbidden()
  const saved = await change()
  if (saved && endsAccess(body, id, shared)) {
    if (sessions.get(id) === entry) sessions.delete(id)
    return response({ saved, signedOut: true })
  }
  const page = await adminPage(
    port,
    serviceOptions,
    members,
    authorized,
    entry,
    owner,
    id,
  )
  return updatedPage(page, approved, saved, entry.proof)
}

type Approved = NonNullable<Administration['approved']>

async function updatedPage(
  page: Awaited<ReturnType<typeof adminPage>>,
  { authorized, verify, owner, active }: Approved,
  saved: boolean,
  proof: string,
) {
  if (!page) return forbidden()
  const grant = await authorized.run(verify, { owner: owner.person })
  return grant.exitCode === 0 && active()
    ? response({ ...page, saved, proof })
    : forbidden()
}

function profileChange(
  { owner, profile, authorized }: Approved,
  body: Record<string, unknown>,
) {
  if (body.action === 'open') return async () => true
  if (body.person !== owner.person) return null
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  const as = { owner: owner.person }
  // Her playback preferences and PIN (#1952), checked again in the write.
  if (body.action === 'playback') {
    const effect = profile(audioProfileSet({ ...by, profile: body.profile }))
    return async () => (await authorized.run(effect, as)).exitCode === 0
  }
  if (
    body.action === 'pin' &&
    (body.pin === null || typeof body.pin === 'string')
  ) {
    const effect = profile(setProfilePin(owner.person, body.pin))
    return async () => (await authorized.run(effect, as)).exitCode === 0
  }
  if (typeof body.value !== 'boolean') return null
  if (body.action === 'public') {
    const effect = profile(setProfilePublic({ ...by, public: body.value }))
    return async () => (await authorized.run(effect, as)).exitCode === 0
  }
  if (body.action === 'history') {
    const effect = profile(setShowHistory({ ...by, show: body.value }))
    return async () => (await authorized.run(effect, as)).exitCode === 0
  }
  return null
}

async function personalChange(
  entry: Administration,
  approved: Approved,
  body: Record<string, unknown>,
  now: () => number,
) {
  const { authorized, owner, account, active, verify } = approved
  const change = profileChange(approved, body)
  if (!change) return forbidden()
  entry.proof = newProof()
  const person = owner.person
  const as = { owner: person, account }
  if (!(await signedIn(authorized, account, owner)) || !active())
    return forbidden()
  const saved = await change()
  // A refused playback profile or PIN keeps the grant: she fixes it and saves.
  if (!saved && body.action !== 'playback' && body.action !== 'pin')
    return forbidden()
  const [result, playback] = await Promise.all([
    authorized.run(publicProfile({ handle: person, viewer: person }), as),
    authorized.run(audioProfile({ person }), as),
  ])
  if (
    result.exitCode !== 0 ||
    playback.exitCode !== 0 ||
    (await authorized.run(verify, as)).exitCode !== 0 ||
    !active()
  )
    return forbidden()
  entry.expires = now() + adminIdle
  const { name, public: open, showHistory } = result.output
  return response({
    person,
    name,
    public: open,
    showHistory: showHistory ?? true,
    playback: playback.output.profile,
    pin: playback.output.protected === true,
    saved,
    proof: entry.proof,
  } satisfies AccountPage & { proof: string })
}
