import { vi } from 'vite-plus/test'
import * as owners from '#/platform/owners'

/** The browser of each request from here on: `owner` signed in and in her own
 * profile, or nobody (null). Gives back what ends it. */
export function signedInAs(owner: owners.Owner | null) {
  const doors = [
    vi.spyOn(owners, 'currentOwner').mockResolvedValue(owner),
    vi.spyOn(owners, 'currentActor').mockResolvedValue(owner),
  ]
  return () => doors.forEach((door) => door.mockRestore())
}
