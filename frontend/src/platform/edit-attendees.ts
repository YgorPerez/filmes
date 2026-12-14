import type { AttendeeEditCommand } from '#/content/session-input'
import { authorize, identity, isResult, destination } from './form-post'
import { editSessionAttendees } from '@filmes/engine'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import { appEngine, logEngineError } from './engine'
import { appNotes } from './notes'
import { inviteAttendees } from './notifications'

/** The Session left the open list (unknown, counted or deleted): back to it. */
const GONE = new Set(['unknown_session', 'closed_session', 'deleted_session'])

export async function serveAttendeeEdit(
  request: AttendeeEditCommand,
  session: string,
) {
  const { owner, origin } = await identity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const attendees = [
    ...new Set(form.attendees.map((person) => person.trim()).filter(Boolean)),
  ]
  const path = sessionPath(session)
  const editor = `${path}?editar=presentes`
  if (attendees.length === 0)
    return destination(`${editor}&erroPresentes=vazio`)

  if (form.told?.trim() === 'sim') {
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
