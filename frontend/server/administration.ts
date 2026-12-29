import { subtitleProviders } from './subtitles/sources'
import { accessChanged, newcomerAdded } from './access-changes'
import { fileTransfer, type Endpoint } from './file-transfer'
import { accountZip, personCsv } from './account-zip'
import {
  approvedLink,
  lastLinkDay,
  mayShowLink,
  herProfileOnTv,
} from './household-link'
import {
  endCode,
  isOfCode,
  isServiceStep,
  serviceStep,
  type ServiceSteps,
} from './tv-services'
import { randomBytes } from 'node:crypto'
import {
  addToCollection,
  addToHouseholdList,
  removeFromCollection,
  removeFromHouseholdList,
  claimLinkState,
  accountLogin,
  audioProfile,
  audioProfileSet,
  avatarSet,
  titleNamesSet,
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
  type ErrorOutput,
  type HouseholdAccessStatus,
  type Outcome,
} from '@filmes/engine'
import { avatarOf } from '@filmes/finder/avatars'
import type {
  householdsFromEngine,
  householdMembers,
  servicesOf,
  HouseholdPerson,
} from '#/platform/households'
import { logEngineError, valueOrCode } from '#/platform/engine-log'
import type { Owner } from '#/platform/owners'
import { shortDate } from '#/ui/dates'
import type {
  AccessStatus,
  AccountPage,
  AdminPage,
  DebridAccount,
  DeviceStatuses,
  ServiceStatus,
  ServiceStatuses,
} from '@filmes/finder/administration'
import { householdTechnicalPath } from '@filmes/finder/household-page'
import { serviceGroups } from '@filmes/finder/service-ids'
import {
  parseCollectionAction,
  parseHouseholdAction,
  householdPath,
} from '#/content/session-request'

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
type Administration = ServiceSteps & {
  household: string
  personal?: string
  code: string
  proof: string
  expires: number
  confirmed?: boolean
  fresh?: () => boolean
  files?: Endpoint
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
  return (
    filmChange(engine, household, owner, body) ??
    householdChange(port(engine), household, owner, body)
  )
}

/** A film in or out of the Coleção or of the Lista da Casa (#2988), with the
 * words the site's forms use; null for any other change. */
function filmChange(
  engine: Engine,
  household: string,
  { person }: Owner,
  body: Record<string, unknown>,
): Save | null {
  const { action } = body
  const [list, verb] = typeof action === 'string' ? action.split('-') : []
  if (list !== 'colecao' && list !== 'lista') return null
  const film = text(body.film)
  const change = parseCollectionAction({
    action: verb,
    film,
    format: list === 'lista' ? 'disco' : text(body.format),
  })
  if (typeof change === 'string') return null
  const input = { household, film: change.film }
  const as = { owner: person }
  if (list === 'lista')
    return async () =>
      done(
        change.kind === 'add'
          ? engine.run(addToHouseholdList(input), as)
          : engine.run(removeFromHouseholdList(input), as),
      )
  return async () =>
    done(
      change.kind === 'add'
        ? engine.run(addToCollection({ ...input, format: change.format }), as)
        : engine.run(removeFromCollection(input), as),
    )
}

/** The value of an outcome that went through; undefined otherwise. */
const succeeded = <A>(outcome: Outcome<A>): A | undefined =>
  outcome.exitCode === 0 ? outcome.output : undefined

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** The debrid services a change names: the whole order, or the one it is
 * about. */
function debridServices(action: string, service: unknown, order: unknown) {
  if (action === 'debrid-ordem') return strings(order) ? order : []
  return typeof service === 'string' ? [service] : []
}

function householdChange(
  data: ReturnType<typeof householdsFromEngine>,
  household: string,
  owner: Owner,
  body: Record<string, unknown>,
) {
  const { action, name, person, services, service, key, username, password } =
    body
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
    debridService: debridServices(action, service, services),
    key: text(key),
    username: text(username),
    password: text(password),
  })
  if (typeof change === 'string' || change.kind === 'delete') return null
  return async () => (await data.act(household, change, owner)).exitCode === 0
}

/** The Acesso compartilhado as the web page and the TV show it (#2135):
 * its status, null without one, with the date written; or that it did not
 * open. */
export type SharedAccess =
  | { opened: true; status: AccessStatus | null }
  | { opened: false }

export function sharedAccess(
  read: Outcome<HouseholdAccessStatus | null>,
): SharedAccess {
  if (read.exitCode !== 0) return { opened: false }
  if (!read.output) return { opened: true, status: null }
  const { identifier, configuredOn, password, linkUntil } = read.output
  return {
    opened: true,
    status: {
      ...(identifier && { identifier }),
      ...(configuredOn && { configuredOn: shortDate(configuredOn) }),
      ...(password && { password }),
      ...(linkUntil && { linkUntil: lastLinkDay(linkUntil) }),
    },
  }
}

/** The status for a device approved by code: only a Dono on her own Conta
 * sees the password and the link (#3205), so it hears of neither. */
const deviceAccess = (status: AccessStatus | null) => {
  if (!status) return null
  const { password: _password, linkUntil: _link, ...rest } = status
  return rest
}

const label = ({ person, name, owner }: HouseholdPerson) => ({
  person,
  name,
  owner,
})

/** What the page of a Casa's Ajustes shows, each read by its name. */
async function adminReads(
  data: ReturnType<typeof householdsFromEngine>,
  household: string,
  owner: Owner,
) {
  const [
    found,
    people,
    services,
    tvs,
    debrid,
    deepl,
    openSubtitles,
    access,
    films,
    platformKey,
    keyRequest,
  ] = await Promise.all([
    data.read(household, owner),
    data.pickable(owner),
    data.services(),
    data.tvs(household, owner),
    data.debrid(household, owner),
    data.deepl(household, owner),
    data.openSubtitles(household, owner),
    data.access(household, owner).then(sharedAccess),
    data.films(household, owner),
    data.platformKey(household, owner),
    data.keyRequest(household, owner),
  ])
  return {
    found,
    people,
    services,
    tvs,
    keys: { debrid, deepl, openSubtitles, platformKey, keyRequest },
    access,
    films,
  }
}

type AdminReads = Awaited<ReturnType<typeof adminReads>>

/** The keys and logins the Casa saved, whether a Chave do Finder is lent to
 * it, and its request for one. */
function savedKeys({
  debrid,
  deepl,
  openSubtitles,
  platformKey,
  keyRequest,
}: AdminReads['keys']) {
  const debridKeys = succeeded(debrid) ?? []
  return {
    service: debridKeys[0]?.service,
    debridKeys,
    platformKey: valueOrCode('platform key', platformKey) ?? false,
    keyRequest: valueOrCode('key request', keyRequest) ?? null,
    deepl: deepl !== null,
    openSubtitles: Boolean(succeeded(openSubtitles)?.username),
  }
}

/** The streaming services the Casa has and the ones it may add. */
function streamingChoices(options: ReturnType<typeof servicesOf>) {
  const { offered, unlisted } = serviceGroups(options)
  return {
    chosen: options.chosen.map((s) => s.id),
    offered: [...unlisted, ...(offered ?? [])].map(({ id, name }) => ({
      id,
      name: name ?? 'Serviço ' + id,
    })),
  }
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
  const { found, people, services, tvs, keys, access, films } =
    await adminReads(port(engine), entry.household, owner)
  if (
    found.exitCode !== 0 ||
    people.exitCode !== 0 ||
    tvs.exitCode !== 0 ||
    !tvs.output.some((tv) => tv.id === id)
  )
    return null
  const h = found.output
  const current = new Set(h.members)
  return {
    name: h.name,
    members: members(h, people.output).map(label),
    others: people.output.filter((p) => !current.has(p.person)).map(label),
    devices: tvs.output.map((tv) => tv.id),
    tvs: tvs.output.map(({ id, name, target, usedOn }) => ({
      id,
      name,
      target,
      usedOn,
    })),
    ...streamingChoices(serviceOptions(h, services)),
    ...savedKeys(keys),
    ...(access.opened && { access: deviceAccess(access.status) }),
    ...films,
  } satisfies Omit<AdminPage, 'saved'>
}

function isDeviceProof(
  body: unknown,
): body is { device: string; proof: string } {
  return (
    !!body &&
    typeof body === 'object' &&
    'device' in body &&
    typeof body.device === 'string' &&
    'proof' in body &&
    typeof body.proof === 'string'
  )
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
    async approveSelf(this: void, engine: Engine, owner: Owner, body: unknown) {
      if (!isDeviceProof(body)) return forbidden()
      const entry = sessions.get(body.device)
      if (
        !entry ||
        entry.personal !== owner.person ||
        entry.proof !== body.proof ||
        entry.approved ||
        entry.expires <= now()
      )
        return forbidden()
      const device = body.device
      const active = () =>
        sessions.get(device) === entry && entry.expires > now()
      if (
        !(await grantApproval(state, engine, owner, { entry, device, active }))
      )
        return forbidden()
      return response({ ok: true })
    },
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
    if (entry.expires <= now() && !isOfCode(entry, 'servico-espera', now()))
      sessions.delete(key)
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
  return response({
    code,
    proof,
    // The device puts it in the approval's QR (#3039).
    household,
    // Short, to type from a TV: it opens Ajustes técnicos on the devices.
    ...(!personal && { path: householdPath(household) + '#tvs' }),
  })
}

function pending({ sessions, now }: State, form: FormData | null) {
  const device = form?.get('device')
  if (typeof device !== 'string') return null
  const entry = sessions.get(device)
  const code = form?.get('code')
  if (
    !entry ||
    !matches(entry, form, code) ||
    entry.confirmed ||
    entry.expires <= now()
  )
    return null
  const active = () => sessions.get(device) === entry && entry.expires > now()

  return { entry, device, active }
}

async function canManagePin(engine: Engine, owner: Owner, person: string) {
  const account = succeeded(await engine.run(accountIdByEmail(owner.email)))
  if (!account) return false
  const target = await engine.run(claimLinkState(person), {
    owner: owner.person,
    account,
  })
  return succeeded(target)?.claimable === true
}

function sameApproval(approved: Approved, owner: Owner) {
  return (
    approved.owner.person === owner.person &&
    approved.owner.email === owner.email &&
    approved.active()
  )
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
  const { entry } = attempt
  if (entry.personal && entry.personal !== owner.person) {
    if (form?.get('keeper') !== 'sim') return forbidden()
    if (!(await canManagePin(engine, owner, entry.personal))) return forbidden()
  } else if (form?.has('keeper')) return forbidden()
  return confirmApproval(state, engine, owner, attempt)
}

async function confirmApproval(
  state: State,
  engine: Engine,
  owner: Owner,
  attempt: NonNullable<ReturnType<typeof pending>>,
) {
  const { entry } = attempt
  if (entry.approved) {
    if (!sameApproval(entry.approved, owner)) return forbidden()
  } else if (!(await grantApproval(state, engine, owner, attempt)))
    return forbidden()
  entry.confirmed = true
  const until = state.now() + adminIdle
  entry.fresh = () => state.now() < until
  return new Response(null, {
    status: 303,
    headers: {
      location:
        householdTechnicalPath(entry.household) + '&feito=administracao#tvs',
      'cache-control': 'private, no-store',
    },
  })
}

function current(
  { sessions, now }: State,
  id: string,
  household: string,
  { proof, action }: Body,
) {
  const entry = sessions.get(id)
  if (
    !entry ||
    entry.household !== household ||
    entry.proof !== proof ||
    (entry.expires <= now() && !isOfCode(entry, action, now()))
  )
    return null
  return entry
}

function startForProfile(
  state: State,
  id: string,
  household: string,
  personal: unknown,
  includes: (person: string) => boolean,
) {
  if (personal === undefined) return start(state, id, household)
  return typeof personal === 'string' && includes(personal)
    ? start(state, id, household, personal)
    : forbidden()
}

function memberApproval(
  entry: Administration,
  includes: (person: string) => boolean,
) {
  if (entry.personal && !includes(entry.personal)) return null
  const approved = entry.approved
  return approved && includes(approved.owner.person) ? approved : null
}

function deviceLabel(name?: string) {
  return name || 'Finder'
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
  const includes = (person: string) => profiles.some((p) => p.person === person)
  if (body.action === 'start')
    return startForProfile(state, id, household, body.personal, includes)
  const entry = current(state, id, household, body)
  if (!entry) return forbidden()
  if (body.action === 'exit') {
    if (entry.approved) endCode(entry, entry.approved.owner)
    state.sessions.delete(id)
    return response({})
  }
  const approved = memberApproval(entry, includes)
  if (!approved) return forbidden()
  if (entry.personal && entry.personal !== approved.owner.person)
    return keeperPin(entry, approved, entry.personal, body, includes)
  return (
    confirmedAnswer(state, engine, entry, approved, body, access.output) ??
    execute(state, engine, entry, approved, id, body)
  )
}

const TRANSFERS: readonly unknown[] = [
  'files',
  'exportar',
  'backup',
  'preview',
  'restore',
  'cancel',
]

/** What only her own approval, confirmed on the site minutes ago, gives:
 * the Link da Casa and her files; null for the settings themselves. */
function confirmedAnswer(
  state: State,
  engine: Engine,
  entry: Administration,
  approved: Approved,
  body: Body,
  device: Parameters<typeof mayShowLink>[3] & {
    id: string
    deviceName?: string
  },
) {
  if (body.action === 'compartilhar')
    return tvLink(engine, entry, approved, body, device)
  if (isServiceStep(body.action))
    return tvServiceStep(state, engine, entry, approved, body, device)
  if (!TRANSFERS.includes(body.action)) return null
  return personalTransfer(
    entry,
    approved,
    body,
    device.profiles,
    state.sessions.values(),
    deviceLabel(device.deviceName) + ' · ' + device.id.slice(-4).toUpperCase(),
  )
}

/** The Link da Casa on the TV (#3206): the approval's grant holds before it
 * is read and again right before it leaves. */
async function tvLink(
  engine: Engine,
  entry: Administration,
  approved: Approved,
  body: Body,
  device: Parameters<typeof mayShowLink>[3],
) {
  const { authorized, account, owner, active, verify } = approved
  if (!mayShowLink(entry, owner.person, body.person, device)) return forbidden()
  const proof = newProof()
  entry.proof = proof
  const as = { owner: owner.person }
  const link = await approvedLink(
    engine,
    entry.household,
    owner.person,
    async () =>
      (await signedIn(authorized, account, owner)) &&
      (await authorized.run(verify, as)).exitCode === 0 &&
      active() &&
      entry.fresh?.() === true &&
      entry.proof === proof,
  )
  if (link === null) return forbidden()
  if (link !== 'refused') return response({ ...link, proof })
  // The device keeps the proof it asked with after a refusal.
  entry.proof = String(body.proof)
  return response({}, 409)
}

/** Her connected services on the TV (#4231). It asks again and again while a
 * code waits, and a lost answer must not end the approval, so the proof stays
 * as it is. */
async function tvServiceStep(
  { sessions, now }: State,
  engine: Engine,
  entry: Administration,
  approved: Approved,
  body: Body,
  device: Parameters<typeof herProfileOnTv>[3] & { id: string },
) {
  const { owner } = approved
  const profile = herProfileOnTv(entry, owner.person, body.person, device)
  if (!profile) return forbidden()
  // The TV asks her PIN again, and her approval goes on.
  if (profile.locked) return response({}, 423)
  const { person, email } = owner
  const answer = await serviceStep(
    entry,
    { person, email, live: stillHers(approved) },
    body,
    now,
    async (active) => {
      const again = await authorize(
        engine,
        owner,
        entry.household,
        device.id,
        () => sessions.get(device.id) === entry && active(),
      )
      return again && stillHers(again)
    },
  )
  return answer ? response({ ...answer, proof: entry.proof }) : forbidden()
}

/** Whether her Conta, her place in the Casa and the TV are as she approved. */
const stillHers =
  ({ authorized, account, owner, active, verify }: Approved) =>
  async () =>
    (await signedIn(authorized, account, owner)) &&
    (await authorized.run(verify, { owner: owner.person })).exitCode === 0 &&
    active()

function nextFileProof(body: Body, previous: string) {
  if (body.step === 'status') return previous
  return typeof body.next === 'string' &&
    body.next !== previous &&
    /^[a-f0-9]{64}$/.test(body.next)
    ? body.next
    : newProof()
}
async function confirmedFiles(
  entry: Administration,
  approved: Approved,
  body: Body,
  sessions: Iterable<Administration>,
  name: string,
) {
  const { authorized, owner, verify } = approved
  if (
    (await authorized.run(verify, { owner: owner.person })).exitCode !== 0 ||
    !approved.active() ||
    entry.proof !== body.proof
  )
    return forbidden()
  // A lost response can be recovered by the native client with a status read.
  const proof = nextFileProof(body, entry.proof)
  entry.proof = proof
  const answer = await fileTransfer(
    sessions,
    entry,
    approved,
    name,
    body,
    proof,
  )
  if (entry.proof !== proof) return forbidden()
  if (!answer.ok) entry.proof = String(body.proof)
  return answer
}

async function personalTransfer(
  entry: Administration,
  approved: Approved,
  body: Body,
  profiles: readonly { person: string; locked?: boolean }[],
  sessions: Iterable<Administration>,
  name: string,
) {
  if (
    !entry.fresh?.() ||
    !entry.personal ||
    body.person !== entry.personal ||
    !profiles.some((p) => p.person === entry.personal && !p.locked)
  )
    return forbidden()
  if (body.action === 'files')
    return confirmedFiles(entry, approved, body, sessions, name)
  return directTransfer(entry, approved, body, entry.personal)
}

async function directTransfer(
  entry: Administration,
  approved: Approved,
  body: Body,
  person: string,
) {
  const proof = newProof()
  entry.proof = proof
  const result =
    body.action === 'exportar'
      ? await personCsv(
          approved.authorized,
          approved.account,
          person,
          body,
          proof,
        )
      : await accountZip(
          approved.authorized,
          approved.account,
          approved.owner,
          body,
          proof,
        )
  if (!approved.active() || entry.proof !== proof) return forbidden()
  if (!result.ok) entry.proof = String(body.proof)
  return result
}

/** A device disconnected, or a new password, has the Casa's live connections
 * checked now (#3373). */
function tellAccess(saved: boolean, action: unknown, household: string) {
  if (saved && (action === 'disconnect' || action === 'login'))
    accessChanged(household)
  if (saved && action === 'por') newcomerAdded()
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
  if (body.action === 'status')
    return liveStatus(port(authorized), entry, approved)
  const change = adminChange(port, authorized, household, owner, body)
  if (!change) return forbidden()
  entry.proof = newProof()
  entry.expires = now() + adminIdle
  if (!(await signedIn(engine, account, owner)) || !active()) return forbidden()
  const saved = await change()
  tellAccess(!!saved, body.action, household)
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

/** A debrid key's status without whose account it is. */
const withoutAccount = (
  status: ServiceStatus<DebridAccount>,
): NonNullable<DeviceStatuses['debrid']> =>
  status.state === 'active'
    ? {
        state: 'active',
        detail: {
          service: status.detail.service,
          premiumUntil: status.detail.premiumUntil,
        },
      }
    : status

function deviceStatuses({
  opensubtitles,
  debrid: keys,
  deepl,
}: ServiceStatuses): DeviceStatuses {
  const debridKeys = keys?.map(({ status, ...key }) => ({
    ...key,
    status: withoutAccount(status),
  }))
  return {
    deepl,
    subtitleProviders: subtitleProviders(),
    opensubtitles:
      opensubtitles?.state === 'active'
        ? {
            state: 'active',
            detail: {
              level: opensubtitles.detail.level,
              remaining: opensubtitles.detail.remaining,
              allowed: opensubtitles.detail.allowed,
            },
          }
        : opensubtitles,
    // An app of before several keys shows the first (#3447).
    debrid: debridKeys?.[0]?.status,
    debridKeys,
  }
}

/** The live status of the Casa's services (#2132), which the TV asks after
 * the page opens, so the page never waits on a slow service. It writes
 * nothing, so the proof stays as it is and the time left does not grow. */
async function liveStatus(
  data: ReturnType<typeof householdsFromEngine>,
  entry: Administration,
  { authorized, account, owner, active, verify }: Approved,
) {
  if (!(await signedIn(authorized, account, owner)) || !active())
    return forbidden()
  const [status, grant] = await Promise.all([
    data.serviceStatus(entry.household, owner),
    authorized.run(verify, { owner: owner.person }),
  ])
  return status && grant.exitCode === 0 && active()
    ? response({
        status: deviceStatuses(status),
        proof: entry.proof,
      } satisfies { status: DeviceStatuses; proof: string })
    : forbidden()
}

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

type Body = Record<string, unknown>
type Author = { person: string; author: { name: string; email: string } }
/** Who changes a profile, and the engine that takes the change. */
type Grant = Pick<Approved, 'owner' | 'authorized' | 'profile'>
type Save = () => Promise<boolean>
const done = async (run: Promise<{ exitCode: number }>) =>
  (await run).exitCode === 0

/** Each change to her own profile, run through the grant that re-checks it
 * in the write; a body of the wrong shape builds nothing. Her playback
 * preferences and PIN came with #1952. */
const PROFILE_CHANGES: Readonly<
  Record<string, (by: Author, body: Body, grant: Grant) => Save | null>
> = {
  playback:
    (by, { profile }, { authorized, profile: approve }) =>
    () =>
      done(
        authorized.run(approve(audioProfileSet({ ...by, profile })), {
          owner: by.person,
        }),
      ),
  titleNames:
    (by, { titleNames }, { authorized, profile: approve }) =>
    () =>
      done(
        authorized.run(approve(titleNamesSet({ ...by, titleNames })), {
          owner: by.person,
        }),
      ),
  // Her Avatar (#1951): an id the gallery lists, or null for her initial.
  avatar: (by, { avatar }, { authorized, profile: approve }) =>
    avatar === null || (typeof avatar === 'string' && avatarOf(avatar))
      ? () =>
          done(
            authorized.run(approve(avatarSet({ ...by, avatar })), {
              owner: by.person,
            }),
          )
      : null,
  pin: (by, { pin }, { authorized, profile: approve }) =>
    pin === null || typeof pin === 'string'
      ? () =>
          done(
            authorized.run(approve(setProfilePin(by.person, pin)), {
              owner: by.person,
            }),
          )
      : null,
  public: (by, { value }, { authorized, profile: approve }) =>
    typeof value === 'boolean'
      ? () =>
          done(
            authorized.run(
              approve(setProfilePublic({ ...by, public: value })),
              {
                owner: by.person,
              },
            ),
          )
      : null,
  history: (by, { value }, { authorized, profile: approve }) =>
    typeof value === 'boolean'
      ? () =>
          done(
            authorized.run(approve(setShowHistory({ ...by, show: value })), {
              owner: by.person,
            }),
          )
      : null,
}

/** Saving refused for one of these keeps the grant: she fixes it and saves. */
const RETRIED = new Set(['playback', 'pin'])

function profileChange(approved: Grant, body: Body): Save | null {
  if (body.action === 'open') return async () => true
  const { owner } = approved
  const build =
    typeof body.action === 'string' &&
    Object.hasOwn(PROFILE_CHANGES, body.action)
      ? PROFILE_CHANGES[body.action]
      : undefined
  if (!build || body.person !== owner.person) return null
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  return build(by, body, approved)
}

/** Her page after a change, or null when the grant no longer holds. */
async function accountPage({
  authorized,
  owner: { person },
  account,
  active,
  verify,
}: Approved) {
  const as = { owner: person, account }
  const page = await profileView(authorized, person, as)
  if (!page) return null
  return (await authorized.run(verify, as)).exitCode === 0 && active()
    ? page
    : null
}

/** What Editar perfil and Reprodução show of her. A Pessoa without a Conta has
 * no Perfil to open or close. */
async function profileView(
  engine: Engine,
  person: string,
  as?: Parameters<Engine['run']>[1],
) {
  const [seen, playback] = await Promise.all([
    engine.run(publicProfile({ handle: person, viewer: person }), as),
    engine.run(audioProfile({ person }), as),
  ])
  if (playback.exitCode !== 0) return failed(playback)
  if (seen.exitCode !== 0 && seen.output.error.code !== 'not_found')
    return failed(seen)
  const perfil = succeeded(seen)
  return {
    person,
    name: playback.output.name,
    public: perfil?.public ?? null,
    showHistory: perfil?.showHistory ?? true,
    playback: playback.output.profile,
    ...(playback.output.titleNames && {
      titleNames: playback.output.titleNames,
    }),
    pin: playback.output.protected === true,
    ...(playback.output.avatar !== undefined && {
      avatar: playback.output.avatar,
    }),
  }
}

function failed(outcome: { output: ErrorOutput }) {
  logEngineError(outcome)
  return null
}

/** Editar perfil and Reprodução of the profile a device has open (#3671), with
 * no approval, as her other pages: `as` runs as someone else's. Her PIN and
 * her files stay behind the approval above. */
export async function openedProfile(
  { as, owner }: { as: Engine; owner: Owner },
  { action, ...body }: Body,
) {
  if (action === 'pin') return forbidden()
  const change = profileChange(
    { authorized: as, owner, profile: (run) => run },
    { ...body, action },
  )
  if (!change) return response({ error: 'invalid_request' }, 400)
  return openedPage(as, owner.person, await change())
}

async function openedPage(as: Engine, person: string, saved: boolean) {
  const page = await profileView(as, person)
  return page
    ? response({ ...page, confirmPin: true, saved } satisfies AccountPage)
    : response({ error: 'unavailable' }, 503)
}

function keeperChange(
  { authorized, owner, profile }: Approved,
  person: string,
  { action, pin, person: target }: Body,
): Save | null {
  if (action === 'open') return async () => true
  if (
    action !== 'pin' ||
    target !== person ||
    (pin !== null && typeof pin !== 'string')
  )
    return null
  return () =>
    done(
      authorized.run(profile(setProfilePin(person, pin)), {
        owner: owner.person,
      }),
    )
}

async function keeperPin(
  entry: Administration,
  approved: Approved,
  person: string,
  body: Body,
  includes: (person: string) => boolean,
) {
  if (!includes(person)) return forbidden()
  const { authorized, owner, active } = approved
  const change = keeperChange(approved, person, body)
  if (!change) return forbidden()
  entry.proof = newProof()
  const as = { owner: owner.person }
  const target = await authorized.run(claimLinkState(person), as)
  if (target.exitCode !== 0 || !target.output.claimable || !active())
    return forbidden()
  return keeperPage(entry, approved, person, await change())
}

async function keeperPage(
  entry: Administration,
  { authorized, owner, verify, active }: Approved,
  person: string,
  saved: boolean,
) {
  const as = { owner: owner.person }
  const playback = await authorized.run(audioProfile({ person }), as)
  if (
    playback.exitCode !== 0 ||
    (await authorized.run(verify, as)).exitCode !== 0 ||
    !active()
  )
    return forbidden()
  return response({
    keeper: owner.person,
    person,
    name: playback.output.name,
    pin: playback.output.protected === true,
    saved,
    proof: entry.proof,
  } satisfies AccountPage & { proof: string })
}

async function personalChange(
  entry: Administration,
  approved: Approved,
  body: Body,
  now: () => number,
) {
  if (body.action === 'pin' && !entry.confirmed) return forbidden()
  const change = profileChange(approved, body)
  if (!change) return forbidden()
  entry.proof = newProof()
  const { authorized, owner, account, active } = approved
  if (!(await signedIn(authorized, account, owner)) || !active())
    return forbidden()
  const saved = await change()
  if (!saved && !RETRIED.has(String(body.action))) return forbidden()
  return personalPage(entry, approved, saved, now)
}

async function personalPage(
  entry: Administration,
  approved: Approved,
  saved: boolean,
  now: () => number,
) {
  const page = await accountPage(approved)
  if (!page) return forbidden()
  entry.expires = now() + adminIdle
  return response({
    ...page,
    ...(!entry.confirmed && { confirmPin: true }),
    saved,
    proof: entry.proof,
  } satisfies AccountPage & { proof: string })
}

async function grantApproval(
  state: State,
  engine: Engine,
  owner: Owner,
  { entry, device, active }: NonNullable<ReturnType<typeof pending>>,
) {
  const approved = await authorize(
    engine,
    owner,
    entry.household,
    device,
    active,
  )
  if (!approved || !active() || entry.approved) return false
  entry.approved = approved
  entry.expires = state.now() + adminIdle
  return true
}
