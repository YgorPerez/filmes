// A gravação de cinema (CAM, telesync, telecine) never plays by itself, even
// when nothing else is left (#4323, #4331): the player says so, and she picks
// one by hand. The server keeps the same rule for what it opens
// (`frontend/server/cinema-recording.ts`).

import type { SourceDetail } from './source-details.ts'

/** What tells a recording from a copy in every list. */
export const RECORDING = 'gravação de cinema'

type File = Pick<SourceDetail, 'camera' | 'unplayable'>

/** The recordings of `files`, once no copy that plays here is among them: the
 * ones to offer. `files` leaves out what failed. */
export const recordingsLeft = <A extends File>(files: readonly A[]): A[] =>
  files.some((d) => !d.camera && !d.unplayable)
    ? []
    : files.filter((d) => d.camera)
