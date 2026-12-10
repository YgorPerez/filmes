// "Baixar meus dados" (#605, map #459, LGPD art. 18): `GET /meus-dados.zip`
// gives the logged-in Conta the ZIP the engine builds (`exportMyData`),
// straight from memory to the browser: nothing is written on the server.
// A Dono of before sign-up, with no Conta yet, and an engine failure go
// back to Meu gosto, which says the file did not come. Server only.

import {
  exportMyData,
  type Engine,
  type MyData,
  type Outcome,
} from '@filmes/engine'
import { MY_DATA_PAGE } from '#/content/my-taste-tabs'
import { currentOwner } from './auth'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { requestAccount } from './request-scope'

/** The engine's ZIP of a Conta. */
export type MyDataSource = (account: string) => Promise<Outcome<MyData>>

export const myDataFromEngine =
  (engine: Engine): MyDataSource =>
  (account) =>
    engine.run(exportMyData({ account }))

const redirect = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

/** The ZIP for `owner`'s Conta `account`, or back to where to go. */
export async function myDataDownload(
  owner: Owner | null,
  account: string | undefined,
  source: MyDataSource,
): Promise<Response> {
  if (!owner) return redirect('/entrar')
  const refused = redirect(`${MY_DATA_PAGE}?erro=meus-dados`)
  if (account === undefined) return refused
  const zip = await source(account)
  if (zip.exitCode !== 0) {
    logEngineError(zip)
    return refused
  }
  return new Response(zip.output.content, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zip.output.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/** The app's download: the logged-in Dono and her Conta, the process's
 * engine. */
export const serveMyData = async (request: Request) => {
  const owner = await currentOwner(request)
  return myDataDownload(owner, requestAccount(), myDataFromEngine(appEngine()))
}
