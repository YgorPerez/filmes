// Opens a file of a debrid only to see whether it serves a play that is trying
// another one (#5012). It starts no wait for the service to fetch anything, and
// keeps account of what it added, for whoever asked to keep it or remove it. An
// entry that the account had is only read.
import {
  isCheckEntry,
  leaveEntry,
  moment,
  recordEntry,
  type Entry,
} from './check-entries'
import {
  DebridFailure,
  noSource,
  type AccountContents,
  type DebridClient,
  type DebridSource,
  type OpenedFile,
  type ReadyFile,
} from './debrid-client'
import { inspectHeld, isNewEntry, removeAdded } from './debrid-files'
import type { FileTracks } from './file-tracks'
import { playbackFile } from './playback-file'

/** A request that adds something is not cancelled once sent: nobody would have
 * the id of what it added. */
const SENT_MS = 10_000
const CLEANUP_MS = 30_000

/** What was read of a file, and through which key it opened. */
export type Read = { client: DebridClient; tracks?: FileTracks }

export type Opened = {
  opened: OpenedFile & { linkId: string }
  /** The file plays: what was added for it is the Casa's from now on. */
  keep: () => void
  /** It does not: what was added for it goes. */
  drop: () => void
}
export type LookedAt = Opened & { read: Read }

/** Opens the file of `source`, in the entry `id` if the account is said to have
 * one, when the service has it ready. `contents` is all that the account had
 * before: without it nobody could tell what was added, so nothing is. */
export async function openToLook(
  client: DebridClient,
  source: DebridSource,
  id: string | undefined,
  contents: Promise<AccountContents | undefined>,
  signal: AbortSignal,
): Promise<Opened> {
  const added: Entry[] = []
  const drop = () => {
    for (const entry of added.splice(0))
      void removeAdded(
        client,
        entry,
        AbortSignal.timeout(CLEANUP_MS),
        'search beside',
      )
  }
  const keep = () => {
    for (const entry of added.splice(0)) leaveEntry(entry)
  }
  const isRecorded = (before: AccountContents, entry: Entry, sent: number) =>
    !before.ids.has(entry.id) && recordEntry(client.account, entry, sent)
  const readIn = async (entry: string) => {
    const file = await inspectHeld(client, source, entry, signal)
    return file ?? Promise.reject(new DebridFailure('file_not_ready'))
  }

  async function add(before: AccountContents): Promise<ReadyFile> {
    const had = before.entries.get(source.hash.toLowerCase())
    if (had) return readIn(had)
    signal.throwIfAborted()
    const sent = moment()
    const made = await client.add(source, AbortSignal.timeout(SENT_MS))
    const entry: Entry = { kind: 'torrents', id: made.id }
    if (made.existed || !isRecorded(before, entry, sent)) return readIn(made.id)
    // Somebody may have added it since the list was read: until its state says
    // that it is new, it is not ours to remove.
    if (!client.checksCache && !(await isNewEntry(client, entry)))
      return readIn(made.id)
    added.push(entry)
    signal.throwIfAborted()
    return client.ready(made.id, source, signal, {
      mayPrepare: () => isCheckEntry(entry),
      atOnce: true,
    })
  }

  try {
    const [held, before] = await Promise.all([
      inspectHeld(client, source, id, signal),
      contents,
    ])
    if (!before)
      throw new DebridFailure('account_down', {
        diagnostic: 'contents/partial',
        inconclusive: true,
      })
    const file = held ?? (await add(before))
    if (file.link === undefined) throw noSource()
    signal.throwIfAborted()
    const sent = moment()
    const opened = await client.open(file, AbortSignal.timeout(SENT_MS))
    const { download } = opened
    if (download) {
      const entry: Entry = { kind: 'downloads', id: download }
      if (isRecorded(before, entry, sent)) added.push(entry)
    }
    signal.throwIfAborted()
    const linkId = playbackFile({ url: file.link })
    return { opened: { ...opened, linkId }, keep, drop }
  } catch (error) {
    drop()
    throw error
  }
}
