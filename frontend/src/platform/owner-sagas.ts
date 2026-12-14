import type { OwnerSagaCommand } from '#/content/taste-inputs'
import { authorize, identity, isResult, destination } from './form-post'
import { recordSeenBatch, type Engine } from '@filmes/engine'
import { RATING_MODE_PATH } from '#/content/gallery-rating'
import { ownerSagaBack } from '#/content/owner-saga-address'
import { isSagaId } from '#/content/sagas'
import { appEngine, logEngineError } from './engine'
import { whoseRating, type Viewer } from './gallery-rating'
import { checkedSagaFilms, sagaChoice, sagaSheetChoice } from './sagas'

export async function ownerSagaChoice(
  engine: Engine,
  owner: Viewer,
  saga: string,
  person?: string,
) {
  const subject = await whoseRating(engine, owner, person)
  return subject.kind === 'ok'
    ? sagaSheetChoice(engine, saga, subject.progress.person)
    : null
}

async function ownerSagaPost(
  request: OwnerSagaCommand,
  owner: Viewer | null,
  engine: Engine,
  origin?: string,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const search = request.search
  const back = ownerSagaBack(search.get('volta'))
  const answer = (status: string) => {
    back.searchParams.set('saga', status)
    return destination(back.pathname + back.search + back.hash)
  }
  const person =
    back.pathname === RATING_MODE_PATH
      ? (search.get('pessoa') ?? undefined)
      : undefined
  const subject = await whoseRating(engine, poster, person)
  if (subject.kind !== 'ok') return answer('falha')

  const form = request.data
  const saga = form.saga
  if (!isSagaId(saga)) return answer('falha')
  const target = subject.progress.person
  const choice = await sagaChoice(engine, saga, target)
  if (choice === null) return answer('falha')
  const available = new Map(choice.films.map(({ id, seen }) => [id, seen]))
  const submitted = checkedSagaFilms(form)
  if (
    submitted.length === 0 ||
    submitted.some(({ film }) => !available.has(film))
  )
    return answer('falha')
  const films = submitted.filter(({ film }) => available.get(film) === false)
  if (films.length > 0) {
    const saved = await engine.run(
      recordSeenBatch({
        person: target,
        saga,
        films,
        author: { name: poster.name, email: poster.email },
      }),
      { owner: poster.person },
    )
    if (saved.exitCode !== 0) {
      logEngineError(saved)
      return answer('falha')
    }
  }
  return answer('gravada')
}

export async function serveOwnerSaga(request: OwnerSagaCommand) {
  const { owner, origin } = await identity(request.http)
  return ownerSagaPost(request, owner, appEngine(), origin)
}
