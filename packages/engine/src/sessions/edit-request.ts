// Editing an open Session's request and Restrições (#372, map #369): the
// app's form gives the whole request again, and saving is a refazer with
// Mantidos. Every film on the current screen is kept: the ones a new Veto
// or Restrição breaks drop and their places refill, and a new Clima or a
// new similar replaces the list (#179, #68). No Python twin.
//
// The edit replaces the request: a field it leaves out is a Restrição
// removed, the inherited ones too (the similar goes with `noSimilar`, Com
// fulano with `noWithPeople`, the Série na ordem back to its default); the
// Exceções (#537) only add up, as on any refazer; the list filters (#988)
// go when the edit leaves them out. The Painel is the exception: left out, the version's
// stays, as on any redo (#503). The Presentes stay the current version's
// unless the edit gives them (#548: a new Session continued in today's open
// one), and the Regra stays, but "de fulano" with fulano gone falls back to
// the default; the size (`count`) is the form's, or the current
// one when it leaves it out. Each film that stays keeps its number. A told
// Session refuses (`closed_session`), and so do a Dono who is not among the
// Presentes and an edit of a version that is no longer the current one.

import { Effect } from 'effect'
import { isMapping, isSequence, yamlToJson } from '../data/yaml.ts'
import {
  DEFAULT_SERIES_ORDER,
  SERIES_ORDER_MODES,
} from '../recommendation/constraints/series-order.ts'
import { seeAttendeeOptions } from './attendee-options.ts'
import type { RecommendSessionRequest } from './open.ts'
import { currentVersion, shownFilms } from './file.ts'
import { editSession, forGroup, openSessionFront } from './redo.ts'
import { sessionRedoRequest } from './redo-request.ts'

/** What the edit form asks: the request and the Restrições, everything
 * the Session keeps in its context. */
export type SessionRequestEdit = Pick<
  RecommendSessionRequest,
  | 'request'
  | 'count'
  | 'maxDuration'
  | 'minDuration'
  | 'since'
  | 'until'
  | 'language'
  | 'child'
  | 'triggers'
  | 'similar'
  | 'unseen'
  | 'noSlow'
  | 'noViolence'
  | 'noSad'
  | 'noMoods'
  | 'onlyMoods'
  | 'tags'
  | 'onlyTags'
  | 'minRating'
  | 'minVotes'
  | 'withPeople'
  | 'watchlistOnly'
  | 'seriesOrder'
  | 'onlyOurs'
  | 'filters'
  | 'panel'
  | 'exceptions'
> & {
  readonly moods: ReadonlyArray<string>
  /** The new group (#548); the current Presentes when left out. */
  readonly attendees?: ReadonlyArray<string>
  /** The version the edit was made on; the current one when left out. */
  readonly version?: number
}

/** The fields of the current request the form shows again, as they were;
 * the similar, the Série na ordem and Só o que temos come from the stored
 * Restrições. */
const EDIT_FIELDS = [
  'request',
  'count',
  'maxDuration',
  'minDuration',
  'since',
  'until',
  'language',
  'child',
  'triggers',
  'unseen',
  'noSlow',
  'noViolence',
  'noSad',
  'noMoods',
  'onlyMoods',
  'tags',
  'onlyTags',
  'minRating',
  'minVotes',
  'watchlistOnly',
  'panel',
] as const satisfies ReadonlyArray<keyof SessionRequestEdit>

/** What the edit form starts with: the current version's request and
 * Restrições, the inherited ones too (the similar's references, Com
 * fulano's people, a Série na ordem other than the default), and who the
 * Presentes are. */
export const sessionRequestEditDraft = (id: string) =>
  Effect.gen(function* () {
    const front = yield* openSessionFront(id)
    const asked = yield* sessionRedoRequest(id)
    const context = front.get('context')
    const list = isMapping(context) ? context.get('constraints') : undefined
    const stored = (isSequence(list) ? list : [])
      .filter(isMapping)
      .map((item) => yamlToJson(item) as Record<string, unknown>)
    const films = stored.find((c) => c['name'] === 'similar')?.['films']
    const people = stored.find((c) => c['name'] === 'with_person')?.['people']
    const exceptions = stored.find((c) => c['name'] === 'exceptions')?.['films']
    const ours = stored.find((c) => c['name'] === 'only_ours')
    const lists = stored.find((c) => c['name'] === 'list_filters')
    const services = ours?.['services']
    const collectionOf = ours?.['household']
    const mode = SERIES_ORDER_MODES.find(
      (m) => m === stored.find((c) => c['name'] === 'series_order')?.['mode'],
    )
    const household = front.get('household')
    const draft: SessionRequestEdit & {
      readonly attendees: ReadonlyArray<string>
      /** The Casa the Session started from (#489), whose services Só o
       * que temos sends (#500). */
      readonly household?: string
      /** The list's kind (#512), which a redo keeps: the form shows it
       * read-only (#933). */
      readonly kind?: 'show'
    } = {
      ...(Object.fromEntries(
        EDIT_FIELDS.filter((key) => asked[key] !== undefined).map((key) => [
          key,
          asked[key],
        ]),
      ) as Pick<SessionRequestEdit, (typeof EDIT_FIELDS)[number]>),
      attendees: asked.attendees ?? [],
      moods: asked.moods ?? [],
      ...(Array.isArray(films) &&
        films.length > 0 && { similar: films.map(String) }),
      ...(Array.isArray(people) &&
        people.length > 0 && { withPeople: people.map(String) }),
      ...(Array.isArray(exceptions) &&
        exceptions.length > 0 && { exceptions: exceptions.map(String) }),
      ...(mode !== undefined &&
        mode !== DEFAULT_SERIES_ORDER && { seriesOrder: mode }),
      ...(ours !== undefined && {
        onlyOurs: {
          services: Array.isArray(services) ? services.map(Number) : [],
          // The Casa whose Coleção counts too (#656).
          ...(typeof collectionOf === 'string' && { household: collectionOf }),
        },
      }),
      // The list filters (#988), without the labels the version kept.
      ...(lists !== undefined && {
        filters: {
          ...(isRecord(lists['include']) && { include: lists['include'] }),
          ...(isRecord(lists['exclude']) && { exclude: lists['exclude'] }),
        },
      }),
      ...(typeof household === 'string' && household !== '' && { household }),
      ...(asked.kind === 'show' && { kind: 'show' as const }),
    }
    return draft
  })

const isRecord = (value: unknown): value is Record<string, never> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The redo's warning about a keep it ignored speaks of `--manter`, which
 * the edit never asked. */
const aboutKeep = (warning: string) => warning.startsWith('--manter ')

/** Redoes open Session `id` with `edit` as its request, keeping the films
 * that still pass. */
export const editSessionRequest = (
  id: string,
  { version, attendees, ...asked }: SessionRequestEdit,
) =>
  Effect.gen(function* () {
    // The draft's Casa (#500) only names the Casa's services: a redo
    // opens no Casa.
    const {
      household: _casa,
      kind: _kind,
      ...edit
    }: Omit<SessionRequestEdit, 'version' | 'attendees'> & {
      readonly household?: string
      readonly kind?: 'show'
    } = asked
    yield* seeAttendeeOptions
    const front = yield* openSessionFront(id)
    const current = yield* sessionRedoRequest(id)
    const keep = shownFilms(currentVersion(front)).map((film) => film.id)
    const group =
      attendees === undefined || attendees.length === 0
        ? { attendees: current.attendees, rule: current.rule, by: current.by }
        : yield* forGroup(current, attendees)
    const redone = yield* editSession(
      front,
      {
        ...edit,
        ...group,
        session: id,
        count: edit.count ?? current.count,
        // Empty words clear the ones the Session kept.
        request: edit.request ?? '',
        noSimilar: !edit.similar?.length,
        noWithPeople: !edit.withPeople?.length,
        seriesOrder: edit.seriesOrder ?? DEFAULT_SERIES_ORDER,
        // Left out is the default, on (#996).
        unseen: edit.unseen ?? true,
        onlyOurs: edit.onlyOurs ?? { services: [] },
        filters: edit.filters ?? {},
        keep: keep.length > 0 ? [keep.join(',')] : undefined,
      },
      version,
    )
    return {
      ...redone,
      warnings: redone.warnings.filter((warning) => !aboutKeep(warning)),
    }
  })
