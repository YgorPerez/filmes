// Playing from a Real-Debrid account given by its key alone, as the tests of
// its behaviour ask for it. The app plays through `debridClient`.
export {
  refreshAddon,
  resolveAddon,
  torrentSources,
  type SourceOptions,
} from './debrid-playback'
export { call } from './real-debrid-client'
