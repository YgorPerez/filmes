import {
  type Mutation,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
import { editSessionAttendees } from '@filmes/engine'
import { all, field } from '#/content/form-fields'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import { appEngine, logEngineError } from './engine'
import { appNotes } from './notes'
import { inviteAttendees } from './notifications'

/** The Session left the open list (unknown, counted or deleted): back to it. */
const GONE = new Set(['unknown_session', 'closed_session', 'deleted_session'])

export async function serveAttendeeEdit(request: Mutation, session: string) {
  const { owner, origin } = await identity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.fields
  const attendees = all(form, 'presentes')
  const path = sessionPath(session)
  const editor = `${path}?editar=presentes`
  if (attendees.length === 0)
    return destination(`${editor}&erroPresentes=vazio`)

  if (field(form, 'contada') === 'sim') {
    const params = new URLSearchParams({ corrigir: 'sim' })
    for (const person of attendees) params.append('presentes', person)
    return destination(`${feedbackPath(session)}?${params}`)
  }

  const edited = await appEngine().run(
    editSessionAttendees(session, attendees),
    {
      owner: poster.person,
    },
  )
  if (edited.exitCode !== 0) {
    if (GONE.has(edited.output.error.code)) return destination(path)
    logEngineError(edited)
    return destination(`${editor}&erroPresentes=falha`)
  }
  void inviteAttendees(session, poster.person)
  const token = appNotes().remember({
    warnings: edited.output.warnings,
    addition: null,
  })
  return destination(`${path}?feito=regerada${token ? `&nota=${token}` : ''}`)
}
