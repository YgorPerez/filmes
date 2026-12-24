import { accountLogin, exportRatings, type Engine } from '@filmes/engine'
import { reply } from '#/platform/app-reply'

export async function personCsv(
  engine: Engine,
  account: string,
  person: string,
  body: unknown,
  proof?: string,
) {
  if (
    !body ||
    typeof body !== 'object' ||
    !('person' in body) ||
    body.person !== person
  )
    return reply({}, 403)
  const format = 'format' in body && body.format
  if (
    format !== 'imdb' &&
    format !== 'letterboxd' &&
    format !== 'letterboxd-watchlist'
  )
    return reply({}, 400)
  const login = await engine.run(accountLogin(account))
  if (login.exitCode !== 0 || login.output?.person !== person)
    return reply({}, 403)
  const file = await engine.run(exportRatings(person, format), {
    owner: person,
    account,
  })
  if (file.exitCode !== 0 || file.output.person !== person)
    return reply({}, 403)
  return reply({ person, format, content: file.output.content, proof })
}
