// The web adapter only needs focus management. @types/react-native-web
// installs a second (non-TV) React Native in the same workspace.
declare module 'react-native-web' {
  export const UIManager: { focus(node: HTMLElement): void }
}

// WebTorrent's prebuilt browser bundle (#2573), as `browser-torrent.ts` uses
// it; the package ships no types for it.
declare module 'webtorrent/dist/webtorrent.min.js' {
  type Listener = (...args: unknown[]) => void
  export type TorrentFile = {
    streamURL: string
    done: boolean
    deselect(): void
  }
  export type Torrent = {
    files: TorrentFile[]
    /** Peers connected now, and bytes a second from them. */
    numPeers: number
    downloadSpeed: number
    /** Bytes verified so far. */
    downloaded: number
    once(
      event: 'ready' | 'download' | 'wire' | 'error',
      listener: Listener,
    ): void
    off(event: 'ready' | 'download' | 'error', listener: Listener): void
    destroy(
      options?: { destroyStore?: boolean },
      done?: (value?: unknown) => void,
    ): void
  }
  export default class WebTorrent {
    constructor(options: Record<string, unknown>)
    add(magnet: string, options: Record<string, unknown>): Torrent
    get(infoHash: string): Promise<Torrent | null>
    createServer(options: { controller: ServiceWorkerRegistration }): {
      close(): void
    }
    destroy(): void
  }
}
