import type { ChoiceSettingsCommand } from '#/content/taste-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// Como o app escolhe on the web (#1000, map #985): the logged-in Pessoa's
// settings for the screen (`choiceSettingsPage`) and the form's post
// (`choiceSettingsAction`), written by the engine through its DataStore,
// signed by her. Server only.

import {
  choiceSettings,
  choiceSettingsSet,
  previewLinkWeight,
  type ChoiceSettingsJson,
  type Engine,
  type Link,
  type LinkWeightPreview,
} from '@filmes/engine'
import {
  choiceBack,
  choicePersonOf,
  isReset,
  parseChoiceForm,
} from '#/content/choice-settings'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { ownerAuthor } from './people'

/** Her settings, or those of `person`, a Pessoa she sees (#1300); null
 * when the engine cannot give them (logged). */
export async function choiceSettingsPage(
  engine: Engine,
  owner: Owner,
  person: string = owner.person,
): Promise<ChoiceSettingsJson | null> {
  const read = await engine.run(choiceSettings({ person }), {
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
  request: ChoiceSettingsCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const reset = isReset(form)
  const other = choicePersonOf(form)
  const back = (answer: Parameters<typeof choiceBack>[0]) =>
    destination(choiceBack(answer, other))
  const current = await choiceSettingsPage(engine, poster, other)
  if (current === null) return back({ refusal: 'falha' })
  const saved = await engine.run(
    choiceSettingsSet({
      person: current.person,
      settings: reset ? {} : parseChoiceForm(form, current.defaults),
      author: ownerAuthor(poster),
    }),
    { owner: poster.person },
  )
  if (saved.exitCode === 0) return back({ done: reset ? 'padrao' : 'salvo' })
  if (saved.output.error.code === 'invalid_usage')
    return back({ refusal: 'invalido' })
  logEngineError(saved)
  return back({ refusal: failureOf(saved) })
}

/** Her solo top 10 now and with one elo at `weight`, before it is saved
 * (#544, #1300); null when the engine cannot answer (logged). Writes
 * nothing. */
export async function linkWeightPreview(
  engine: Engine,
  owner: Owner,
  ask: { person: string; link: Link; weight: number },
): Promise<LinkWeightPreview | null> {
  const outcome = await engine.run(previewLinkWeight(ask), {
    owner: owner.person,
  })
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

// --- the app's -----------------------------------------------------------------

export const appChoiceSettings = (owner: Owner, person?: string) =>
  choiceSettingsPage(appEngine(), owner, person)

export const appLinkWeightPreview = (
  owner: Owner,
  ask: Parameters<typeof linkWeightPreview>[2],
) => linkWeightPreview(appEngine(), owner, ask)

export const serveChoiceSettings = async (request: ChoiceSettingsCommand) => {
  const { owner, origin } = await identity(request.http)
  return choiceSettingsAction(request, owner, appEngine(), origin)
}
