// The database's copy of the Sessions, derived from their files
// (`sessao/banco.py`). A rebuild loads them all (`reloadSessions`, the
// loading step `40_sessoes`); a write of one Session file syncs that one
// (`syncSession`) in the same transaction, so the next Recomendação sees
// its Fatos without a rebuild. The rows keep Python's Portuguese values
// (`padrao`, `nota`, `gostou`).

import { Effect } from 'effect'
import {
  pyStrValue,
  isMapping,
  isPyInt,
  pyTruthy,
  isSequence,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { comments, reactions, REPORT_LEVELS, sessionSeen } from './facts.ts'
import {
  isDeleted,
  erasedSessionIds,
  readSessionFile,
  sessionIds,
} from './file.ts'
import type { RuleName } from '../recommendation/rule.ts'
import type { DataStore } from '../data/DataStore.ts'
import { isShow } from './show-episodes.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** A Regra's name as `sessoes.regra` keeps it. */
export const DB_RULES: Readonly<Record<RuleName, string>> = {
  default: 'padrao',
  average: 'media',
  by: 'de',
}

const SESSION_TABLES = [
  'notas',
  'ja_visto',
  'reacoes',
  'declarados',
  'sessao_presentes',
  'sessao_recomendacao',
  'sessao_casa',
] as const

/** A frontmatter scalar as sqlite3 binds it: an int as an integer, text
 * as text, None as NULL. */
const bind = (
  value: YamlValue | undefined,
): string | number | bigint | null => {
  if (value === undefined || value === null) return null
  if (isPyInt(value)) return value.int
  if (typeof value === 'boolean') return value ? 1 : 0
  return pyStrValue(value)
}

/** The Dono slugs a Session's Fatos are told by: the Session's `owner`,
 * or, in a file without one (the #10 prototype), every Pessoa with
 * `dono = 1`, as Python. */
export const ownersOf = (db: Connection, front: YamlMapping) =>
  Effect.gen(function* () {
    const owner = front.get('owner')
    if (pyTruthy(owner)) return new Set([pyStrValue(owner ?? null)])
    const rows = yield* db.all(
      'SELECT slug FROM pessoas WHERE dono = 1 ORDER BY slug',
    )
    return new Set(rows.map((row) => String(row['slug'])))
  })

/** The `sessoes` row of a Session, with its Presentes and its
 * Recomendação. */
const insertSession = (
  db: Connection,
  id: string,
  front: YamlMapping,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const rule = front.get('rule')
    const ruleOf = isMapping(rule) ? rule : new Map<string, YamlValue>()
    const ruleName = ruleOf.get('name')
    const feedback = front.get('feedback')
    const context = front.get('context')
    yield* db.run(
      `INSERT INTO sessoes (id, data, regra, regra_pessoa, pedido, escolhido, escolhido_na_recomendacao, feedback_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      pyStrValue(front.get('date') ?? null),
      ruleName === undefined
        ? 'padrao'
        : (DB_RULES[ruleName as RuleName] ?? bind(ruleName)),
      bind(ruleOf.get('person')),
      isMapping(context) ? bind(context.get('request')) : null,
      bind(front.get('chosen')),
      bind(front.get('chosen_in_recommendation')),
      pyTruthy(feedback) && isMapping(feedback)
        ? pyStrValue(feedback.get('recorded_on') ?? null)
        : null,
    )
    const household = front.get('household')
    if (typeof household === 'string' && household !== '')
      yield* db.run(
        'INSERT INTO sessao_casa (sessao, casa) VALUES (?, ?)',
        id,
        household,
      )
    const attendees = front.get('attendees')
    for (const person of isSequence(attendees) ? attendees : [])
      yield* db.run(
        'INSERT INTO sessao_presentes (sessao, pessoa) VALUES (?, ?)',
        id,
        bind(person),
      )
    const recommendation = front.get('recommendation')
    for (const item of isSequence(recommendation) ? recommendation : [])
      if (isMapping(item))
        yield* db.run(
          'INSERT INTO sessao_recomendacao (sessao, posicao, filme_id) VALUES (?, ?, ?)',
          id,
          bind(item.get('position')),
          bind(item.get('id')),
        )
  })

/** Whether the chosen title is a Série de TV: its Feedback gives no Nota
 * nor Já visto of the show, whose episodes do (#523). */
const choseShow = (db: Connection, front: YamlMapping) => {
  const chosen = front.get('chosen')
  return pyTruthy(chosen)
    ? isShow(db, pyStrValue(chosen ?? null))
    : Effect.succeed(false)
}

/** The Session's reactions, and the Notas among them; none of a show. */
const insertReactions = (
  db: Connection,
  id: string,
  front: YamlMapping,
  show: boolean,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    for (const r of yield* reactions(id, front)) {
      if (!isDeleted(front)) {
        const level = r.reaction === null ? null : REPORT_LEVELS[r.reaction].db
        yield* db.run(
          `INSERT INTO reacoes (fato_id, sessao, pessoa, filme_id, tipo, nota, reacao, repassada, valor, data, fonte)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          r.factId,
          r.session,
          r.person,
          r.filmId,
          r.kind === 'rating' ? 'nota' : 'relato',
          r.rating,
          level,
          r.relayed ? 1 : 0,
          r.value,
          r.date,
          r.source,
        )
      }
      if (r.kind === 'rating' && !show)
        yield* db.run(
          'INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, sessao) VALUES (?, ?, ?, ?, ?, ?, ?)',
          r.factId,
          r.person,
          r.filmId,
          r.rating,
          r.date,
          r.source,
          r.session,
        )
    }
  })

/** The Declarados and Já vistos the Session's Fatos give. */
const insertOwnerFacts = (
  db: Connection,
  id: string,
  front: YamlMapping,
  show: boolean,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const owners = yield* ownersOf(db, front)
    for (const c of comments(id, front, owners))
      yield* db.run(
        `INSERT INTO declarados (fato_id, pessoa, data, fonte, especifico, reacao, alvo, rotulo, texto, sessao)
         VALUES (?, ?, ?, ?, 1, ?, ?, (SELECT ${displayTitleSql('filmes')} FROM filmes WHERE id = ?), ?, ?)`,
        c.factId,
        c.person,
        c.date,
        c.source,
        c.reaction,
        c.filmId,
        c.filmId,
        c.text,
        c.session,
      )
    // The Filme escolhido is an Assistida on the Session's date (#609).
    const night = pyStrValue(front.get('date') ?? null)
    for (const v of show ? [] : sessionSeen(id, front, owners))
      yield* db.run(
        'INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte, sessao, assistida) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        v.factId,
        v.person,
        v.filmId,
        v.kind,
        v.date,
        v.source,
        v.session,
        night,
      )
  })

/** Drops all derived rows of this Session before erasing or reloading it. */
export const clearSession = (db: Connection, id: string) =>
  Effect.gen(function* () {
    for (const table of SESSION_TABLES)
      yield* db.run(`DELETE FROM ${table} WHERE sessao = ?`, id)
    yield* db.run('DELETE FROM sessoes WHERE id = ?', id)
  })

/** Clears the rows of every Session the database has and `ids` lacks
 * (#606): one erased with its Dono's Conta leaves no file nor marker. */
export const dropAbsentSessions = (db: Connection, ids: readonly string[]) =>
  Effect.gen(function* () {
    const keep = new Set(ids)
    const found = new Set<string>()
    for (const table of [...SESSION_TABLES, 'sessoes'])
      for (const row of yield* db.all(
        table === 'sessoes'
          ? 'SELECT id AS sessao FROM sessoes'
          : `SELECT DISTINCT sessao FROM ${table} WHERE sessao IS NOT NULL`,
      ))
        found.add(String(row['sessao']))
    for (const id of found) if (!keep.has(id)) yield* clearSession(db, id)
  })

/** Replaces one Session's rows with its frontmatter's. Deleted Sessions
 * contribute taste without a Session row or Satisfação reactions. */
export const syncSession = (
  db: Connection,
  id: string,
  front: YamlMapping,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    yield* clearSession(db, id)
    if (!isDeleted(front)) yield* insertSession(db, id, front)
    const show = yield* choseShow(db, front)
    yield* insertReactions(db, id, front, show)
    yield* insertOwnerFacts(db, id, front, show)
  })

/** Loads every Session file into `db` (`carregar_todas`, the rebuild's
 * step `40_sessoes`). Returns the ids, in file order. */
export const loadSessions = (
  db: Connection,
): Effect.Effect<
  ReadonlyArray<string>,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const erased = new Set(yield* erasedSessionIds)
    for (const id of erased) yield* clearSession(db, id)
    const ids = (yield* sessionIds).filter((id) => !erased.has(id))
    for (const id of ids) {
      const { frontmatter } = yield* readSessionFile(id)
      yield* syncSession(db, id, frontmatter)
    }
    return ids
  })

/** Reloads every Session's rows from filmes-dados (`banco.carregar_todas`):
 * the start of a server whose database was built before the latest
 * writes. Returns the ids loaded. Deletion markers also clear older rows of erased Sessions. */
export const reloadSessions: Effect.Effect<
  ReadonlyArray<string>,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadSessions))
