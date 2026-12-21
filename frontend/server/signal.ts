// `/api/tv/sinal`: the Finder's WebTorrent tracker over WebSocket (#2574),
// signaling only. The rules are in `signaling.ts`.
import { defineWebSocketHandler } from 'nitro'
import { processSignaling } from './signaling'

export default defineWebSocketHandler({
  open(peer) {
    processSignaling().open(peer)
  },
  message(peer, message) {
    processSignaling().message(peer, message.text())
  },
  close(peer) {
    processSignaling().close(peer)
  },
  error(peer) {
    processSignaling().close(peer)
  },
})
