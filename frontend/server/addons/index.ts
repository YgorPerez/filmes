// The Stremio addons source resolution asks, in order: one file each.
import type { Addon } from './stremio'
import torrentioLite from './torrentio-lite'

export const addons: readonly Addon[] = [torrentioLite]
