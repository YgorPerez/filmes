import { appEngine } from './engine'
import { ownToWatch } from './households'

/** A page of Para ver (#3682) of the profile in use, or null when the
 * engine cannot run or the cursor is of another order. */
export async function appToWatch(
  owner: string,
  asked: Readonly<Record<string, unknown>>,
) {
  const page = await ownToWatch(appEngine(), { person: owner }, asked)
  return page.exitCode === 0 ? page.output : null
}
