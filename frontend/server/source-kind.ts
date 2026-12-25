/** What a source is of. */
export type SourceKind = 'torrent' | 'usenet' | 'direct'

/** Whether only a debrid that takes Usenet opens the source: no device has
 * peers for it. */
export const isUsenet = ({ kind }: { kind?: SourceKind }) => kind === 'usenet'
