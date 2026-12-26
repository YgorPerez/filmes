import {
  accountLogin,
  exportRatings,
  exportMyData,
  restoreMyData,
  type Engine,
  type Author,
} from '@filmes/engine'
import { reply } from '#/platform/app-reply'
import { PendingRestores } from '#/platform/push'
import { MAX_UPLOAD_BYTES } from '#/content/import-form'

const pending = new PendingRestores()
const denied = () => reply({}, 403)

export async function accountZip(
  engine: Engine,
  account: string,
  owner: Author & { person: string },
  input: unknown,
  proof?: string,
) {
  if (
    !input ||
    typeof input !== 'object' ||
    !('person' in input) ||
    input.person !== owner.person ||
    !('action' in input)
  )
    return denied()
  const login = await engine.run(accountLogin(account))
  if (login.exitCode !== 0 || login.output?.person !== owner.person)
    return denied()
  const { person, name, email } = owner
  const as = { owner: person, account }
  if (input.action === 'backup') {
    const file = await engine.run(exportMyData({ account }), as)
    if (file.exitCode !== 0) return reply({}, 503)
    return reply({
      person,
      proof,
      content: Buffer.from(file.output.content).toString('base64'),
    })
  }
  const dryRun = input.action === 'preview'
  const zip = archive(input, account)
  if (!zip) return reply({}, dryRun ? 400 : 409)
  if (input.action === 'cancel') return reply({ person, proof })
  const result = await engine.run(
    restoreMyData({ account, zip, dryRun, author: { name, email } }),
    as,
  )
  if (result.exitCode !== 0)
    return reply({}, result.output.error.code === 'invalid_usage' ? 400 : 503)
  return reply({
    person,
    proof,
    report: result.output,
    token: dryRun ? pending.keep(account, zip, result.output) : undefined,
  })
}

function archive(input: object & { action: unknown }, account: string) {
  if (input.action === 'preview') return uploadedArchive(input)

  return (input.action === 'restore' || input.action === 'cancel') &&
    'token' in input &&
    typeof input.token === 'string'
    ? pending.take(account, input.token)
    : null
}

function uploadedArchive(input: object) {
  if (!('content' in input)) return null
  return Buffer.isBuffer(input.content) &&
    input.content.length > 0 &&
    input.content.length <= MAX_UPLOAD_BYTES
    ? input.content
    : null
}

/** Her ratings in another site's format. */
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
    return denied()
  const format = 'format' in body && body.format
  if (
    format !== 'imdb' &&
    format !== 'letterboxd' &&
    format !== 'letterboxd-watchlist'
  )
    return reply({}, 400)
  const login = await engine.run(accountLogin(account))
  if (login.exitCode !== 0 || login.output?.person !== person) return denied()
  const file = await engine.run(exportRatings(person, format), {
    owner: person,
    account,
  })
  if (file.exitCode !== 0 || file.output.person !== person) return denied()
  return reply({ person, format, content: file.output.content, proof })
}
