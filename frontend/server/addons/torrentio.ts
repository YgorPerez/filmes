// Torrentio's public instance, configured for Brazil: its Brazilian providers
// (Comando, BluDV, Mico-Leão Dublado) beside the international ones, Portuguese
// releases first, and no cam or screener copies.
import { stremioAddon } from './stremio'

export default stremioAddon(
  'torrentio',
  'https://torrentio.strem.fun/providers=yts,eztv,rarbg,1337x,thepiratebay,kickasstorrents,torrentgalaxy,magnetdl,comando,bludv,micoleaodublado%7Clanguage=portuguese%7Cqualityfilter=scr,cam/',
)
