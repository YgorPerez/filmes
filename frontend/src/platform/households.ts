// The Casa pages (#487): the Dono's Casas, a new one, and a Casa's page with
// its members. Every read and write runs as the logged-in Dono, and the
// engine shows her only the Casas she is in (#485): to anyone else a Casa
// does not exist, and its page is the 404. A form posts to
// `/casas/nova/enviar` or `/casas/<slug>/acao`, which goes back to a page
// with what happened. Server only.

import {
  addHouseholdMember,
  createHousehold,
  deleteHousehold,
  listHouseholds,
  readHousehold,
  readPeople,
  removeHouseholdMember,
  renameHousehold,
  type Engine,
  type ErrorOutput,
  type ErrorReason,
  type HouseholdJson,
  type Outcome,
} from '@filmes/engine'
import {
  HOUSEHOLDS_PATH,
  NEW_HOUSEHOLD_PATH,
  householdPath,
  parseHouseholdAction,
  parseNewHousehold,
  type HouseholdAction,
  type HouseholdNotice,
  type HouseholdRefusal,
  type NewHouseholdForm,
} from '#/content/household-form'
import { field } from '#/content/form-fields'
import type { HouseholdDefaults } from '#/content/household-defaults'
import { appEngine, logEngineError } from './engine'
import { appPoster, failureOf, formPoster, seeOther } from './form-post'
import type { Owner } from './owners'

/** A Pessoa as the Casa pages show her: her name, and whether she is a
 * Dono (the tag beside her name). */
export type HouseholdPerson = { person: string; name: string; owner: boolean }

/** A Casa in the list: its members by name, in the order they came in. */
export type HouseholdEntry = {
  household: string
  name: string
  members: HouseholdPerson[]
}

/** What a Casa's page shows. The sections of the next tickets (Padrões,
 * Serviços, Lista, Sessões) add their fields here. */
export type HouseholdPage = HouseholdEntry & {
  /** The Dono who created it, by name (the slug when her file is gone). */
  createdBy: string
  /** `YYYY-MM-DD`. */
  createdOn: string
  /** The Pessoas not in it, who the Dono can put in. */
  others: HouseholdPerson[]
  /** What a Session started from it takes (#489). */
  defaults: HouseholdDefaults
}

/** What the pages and the forms need from the engine, as the Dono. */
export interface Households {
  people(): Promise<Outcome<HouseholdPerson[]>>
  list(owner: Owner): Promise<Outcome<readonly HouseholdJson[]>>
  read(household: string, owner: Owner): Promise<Outcome<HouseholdJson>>
  create(input: NewHouseholdForm, owner: Owner): Promise<Outcome<string>>
  act(
    household: string,
    action: HouseholdAction,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

/** The outcome's value through `f`; an error goes on as it is. */
const mapped =
  <A, B>(f: (a: A) => B) =>
  (done: Outcome<A>): Outcome<B> =>
    done.exitCode === 0 ? { exitCode: 0, output: f(done.output) } : done

export function householdsFromEngine(engine: Engine): Households {
  return {
    people: () =>
      engine.run(readPeople).then(
        mapped((people) =>
          people.map(({ slug, name, owner }) => ({
            person: slug,
            name,
            owner,
          })),
        ),
      ),
    list: (owner) =>
      engine
        .run(listHouseholds({}), { owner: owner.person })
        .then(mapped((list) => list.households)),
    read: (household, owner) =>
      engine.run(readHousehold({ household }), { owner: owner.person }),
    create: (input, owner) =>
      engine
        .run(createHousehold(input), { owner: owner.person })
        .then(mapped((made) => made.household)),
    act(household, action, owner) {
      const as = { owner: owner.person }
      switch (action.kind) {
        case 'rename':
          return engine.run(
            renameHousehold({ household, name: action.name }),
            as,
          )
        case 'add':
          return engine.run(
            addHouseholdMember({ household, person: action.person }),
            as,
          )
        case 'remove':
          return engine.run(
            removeHouseholdMember({ household, person: action.person }),
            as,
          )
        case 'delete':
          return engine.run(deleteHousehold({ household }), as)
      }
    },
  }
}

/** The members by name; one whose file is gone keeps her slug. */
const membersOf = (
  household: HouseholdJson,
  people: readonly HouseholdPerson[],
): HouseholdPerson[] =>
  household.members.map(
    (slug) =>
      people.find((p) => p.person === slug) ?? {
        person: slug,
        name: slug,
        owner: false,
      },
  )

const entryOf = (
  household: HouseholdJson,
  people: readonly HouseholdPerson[],
): HouseholdEntry => ({
  household: household.household,
  name: household.name,
  members: membersOf(household, people),
})

/** `/casas`: the Casas the Dono is in, by name; null when the engine
 * cannot run here (the log says why). */
export async function householdsList(
  households: Households,
  owner: Owner,
): Promise<HouseholdEntry[] | null> {
  const [list, people] = await Promise.all([
    households.list(owner),
    households.people(),
  ])
  if (list.exitCode !== 0) return failed(list)
  if (people.exitCode !== 0) return failed(people)
  return list.output.map((h) => entryOf(h, people.output))
}

/** `/casas/nova`: the Pessoas the Dono can put in a new Casa (everyone
 * but her, who is always in it); null when the engine cannot run. */
export async function newHouseholdPage(
  households: Households,
  owner: Owner,
): Promise<HouseholdPerson[] | null> {
  const people = await households.people()
  if (people.exitCode !== 0) return failed(people)
  return people.output.filter((p) => p.person !== owner.person)
}

/** `/casas/<slug>`: the Casa, `unknown` when there is none the Dono is in
 * (the 404), null when the engine cannot run. */
export async function householdPage(
  household: string,
  households: Households,
  owner: Owner,
): Promise<HouseholdPage | 'unknown' | null> {
  const [found, people] = await Promise.all([
    households.read(household, owner),
    households.people(),
  ])
  if (found.exitCode !== 0)
    return found.output.error.code === 'unknown_household'
      ? 'unknown'
      : failed(found)
  if (people.exitCode !== 0) return failed(people)
  const h = found.output
  const members = new Set(h.members)
  const creator = people.output.find((p) => p.person === h.createdBy)
  return {
    ...entryOf(h, people.output),
    createdBy: creator?.name ?? h.createdBy,
    createdOn: h.createdOn,
    others: people.output.filter((p) => !members.has(p.person)),
    defaults: h.defaults,
  }
}

const failed = (outcome: { output: ErrorOutput }): null => {
  logEngineError(outcome)
  return null
}

/** The form's reason for each of the engine's that a Casa form can meet;
 * the rest are a failure, which the log explains. */
const REFUSALS: Partial<Record<ErrorReason, HouseholdRefusal>> = {
  name_required: 'nome',
  name_too_long: 'nome-longo',
  not_member: 'fora',
  last_owner: 'ultimo-dono',
}

function refusalOf(outcome: { output: ErrorOutput }): HouseholdRefusal {
  const { code, reason } = outcome.output.error
  const refusal = reason === undefined ? undefined : REFUSALS[reason]
  if (refusal !== undefined) return refusal
  if (code === 'unknown_person' || code === 'ambiguous_person') return 'pessoa'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The list, saying the Casa a form was about is gone. */
const goneTo = () => seeOther(`${HOUSEHOLDS_PATH}?erro=casa`)

/** `POST /casas/nova/enviar`: creates the Casa as the logged-in Dono, with
 * her in it, and opens its page (`?feito=criada`); refused, back to the
 * form with why and the name typed. */
export async function householdCreateAction(
  request: Request,
  owner: Owner | null,
  households: Households,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const form = await request.formData()
  const refused = (refusal: HouseholdRefusal) => {
    const params = new URLSearchParams({ erro: refusal })
    const name = field(form, 'nome')
    if (name !== undefined) params.set('nome', name)
    return seeOther(`${NEW_HOUSEHOLD_PATH}?${params.toString()}`)
  }
  const input = parseNewHousehold(form)
  if (typeof input === 'string') return refused(input)
  const made = await households.create(input, poster)
  if (made.exitCode !== 0) return refused(refusalOf(made))
  return seeOther(`${householdPath(made.output)}?feito=criada`)
}

const NOTICES: Record<
  Exclude<HouseholdAction['kind'], 'delete'>,
  HouseholdNotice
> = { rename: 'renomeada', add: 'posta', remove: 'tirada' }

/** `POST /casas/<slug>/acao`: runs the form's action on the Casa as the
 * logged-in Dono and goes back to its page with what happened. A deleted
 * Casa goes to the list (`?feito=excluida`), and so does one the Dono can
 * no longer see (`?erro=casa`): she took herself out, or it is gone. */
export async function householdAction(
  request: Request,
  household: string,
  owner: Owner | null,
  households: Households,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const back = (query: string) =>
    seeOther(`${householdPath(household)}?${query}`)
  const action = parseHouseholdAction(await request.formData())
  if (typeof action === 'string') return back(`erro=${action}`)
  const done = await households.act(household, action, poster)
  if (done.exitCode !== 0)
    return done.output.error.code === 'unknown_household'
      ? goneTo()
      : back(`erro=${refusalOf(done)}`)
  if (action.kind === 'delete')
    return seeOther(`${HOUSEHOLDS_PATH}?feito=excluida`)
  if (action.kind === 'remove' && action.person === poster.person)
    return seeOther(HOUSEHOLDS_PATH)
  return back(`feito=${NOTICES[action.kind]}`)
}

// --- the app's ---------------------------------------------------------------

const appHouseholds = () => householdsFromEngine(appEngine())

export const appHouseholdsList = (owner: Owner) =>
  householdsList(appHouseholds(), owner)

export const appNewHouseholdPage = (owner: Owner) =>
  newHouseholdPage(appHouseholds(), owner)

export const appHouseholdPage = (household: string, owner: Owner) =>
  householdPage(household, appHouseholds(), owner)

export const serveHouseholdCreate = (request: Request) => {
  const { owner, origin } = appPoster(request)
  return householdCreateAction(request, owner, appHouseholds(), origin)
}

export const serveHouseholdAction = (request: Request, household: string) => {
  const { owner, origin } = appPoster(request)
  return householdAction(request, household, owner, appHouseholds(), origin)
}
