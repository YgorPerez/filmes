import { decodedCodecs } from '@filmes/finder/decoded-codecs'
import { opensMkv } from '@filmes/finder/native-containers'

/** What this TV opens by itself (#4025): the page reads and converts nothing.
 * The clip is tried on every browser: those of a TV do not say which engine
 * they are, and the resolver only needs to know whether it opened. */
async function probed(clip: string) {
  const probe = document.createElement('video')
  const containers = ['mp4', 'webm'].filter(
    (container) => probe.canPlayType('video/' + container) !== '',
  )
  const late = new Promise<boolean>((resolve) => {
    setTimeout(() => resolve(false), 3000)
  })
  if (await Promise.race([opensMkv(clip), late])) containers.unshift('mkv')
  return {
    ...decodedCodecs(probe),
    nativeContainers: containers,
    extension: false,
  }
}
let known: ReturnType<typeof probed> | undefined
export const capabilities = (clip: string) => (known ??= probed(clip))
