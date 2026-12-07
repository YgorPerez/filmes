// Como o app escolhe on the web (#1000, map #985): the logged-in Pessoa's
// settings for the screen (`choiceSettingsPage`) and the form's post
// (`choiceSettingsAction`), written by the engine through its DataStore,
// signed by her. Server only.

import {
  choiceSettings,
  choiceSettingsSet,
  type ChoiceSettingsJson,
  type Engine,
} from '@filmes/engine'
import { choiceBack, isReset, parseChoiceForm } from '#/content/choice-settings'
import { appEngine, logEngineError } from './engine'
import { appPoster, failureOf, formPoster, seeOther } from './form-post'
import type { Owner } from './owners'
import { ownerAuthor } from './people'

/** Her settings; null when the engine cannot give them (logged). */
export async function choiceSettingsPage(
  engine: Engine,
  owner: Owner,
): Promise<ChoiceSettingsJson | null> {
  const read = await engine.run(choiceSettings({ person: owner.person }), {
    owner: owner.person,
  })
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** `POST /meu-gosto/como-escolhe/enviar`: saves the form as her settings,
 * or takes them all back to the default (`acao=padrao`), and goes back to
 * the screen saying how it went. Only a Dono, and only a form of this
 * site. */
export async function choiceSettingsAction(
  request: Request,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const form = await request.formData()
  const reset = isReset(form)
  const current = await choiceSettingsPage(engine, poster)
  if (current === null) return seeOther(choiceBack({ refusal: 'falha' }))
  const saved = await engine.run(
    choiceSettingsSet({
      person: poster.person,
      settings: reset ? {} : parseChoiceForm(form, current.defaults),
      author: ownerAuthor(poster),
    }),
    { owner: poster.person },
  )
  if (saved.exitCode === 0)
    return seeOther(choiceBack({ done: reset ? 'padrao' : 'salvo' }))
  if (saved.output.error.code === 'invalid_usage')
    return seeOther(choiceBack({ refusal: 'invalido' }))
  logEngineError(saved)
  return seeOther(choiceBack({ refusal: failureOf(saved) }))
}

// --- the app's -----------------------------------------------------------------

export const appChoiceSettings = (owner: Owner) =>
  choiceSettingsPage(appEngine(), owner)

export const serveChoiceSettings = async (request: Request) => {
  const { owner, origin } = await appPoster(request)
  return choiceSettingsAction(request, owner, appEngine(), origin)
}
