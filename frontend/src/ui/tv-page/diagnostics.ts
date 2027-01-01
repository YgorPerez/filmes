import { latestCode } from '@filmes/finder/playback-code'
import { tvKey } from './keys'
import type { Casa, TvSite } from './site'

export const tvProfile = (household: string, person: string) =>
  'tv:' + JSON.stringify([household, person])

/** Never leave a profile's code on the shared waiting screen. */
export function diagnostics(
  casa: Casa,
  site: Pick<TvSite, 'casa' | 'unlock' | 'lock'>,
) {
  const button = document.createElement('button')
  const label = 'Diagnóstico da última reprodução'
  let at = 0
  let turn = 0
  let timer: ReturnType<typeof setTimeout>
  const pin = document.createElement('input')
  pin.type = 'password'
  pin.inputMode = 'numeric'
  pin.maxLength = 4
  pin.autocomplete = 'off'
  pin.placeholder = 'PIN do perfil'
  pin.setAttribute('aria-label', pin.placeholder)
  function close() {
    turn++
    clearTimeout(timer)
    pin.value = ''
    pin.remove()
    button.textContent = label
    button.disabled = false
    button.onclick = choose
    button.onkeydown = null
  }
  function choose() {
    close()
    const profile = casa.profiles[at]
    if (!profile) return
    button.textContent = '← ' + profile.name + ' → · Ver código'
    if (profile.locked) {
      button.before(pin)
      pin.focus()
    } else button.focus()
    timer = setTimeout(close, 60000)
    button.onkeydown = pin.onkeydown = (event) => {
      const key = tvKey(event)
      if (key === 'left' || key === 'right') {
        event.preventDefault()
        at =
          (at + (key === 'left' ? -1 : 1) + casa.profiles.length) %
          casa.profiles.length
        choose()
      } else if (key === 'back' && !pin.value) close()
      else if (key === 'ok' && event.target === pin) {
        event.preventDefault()
        button.click()
      }
    }
    button.onclick = () => void reveal(profile.person, turn)
  }
  async function reveal(person: string, current: number) {
    const digits = pin.value
    pin.value = ''
    button.disabled = true
    const fresh = await site.casa()
    if (turn !== current) return
    const profile =
      fresh !== 'out' &&
      'profiles' in fresh &&
      fresh.household === casa.household
        ? fresh.profiles.find((item) => item.person === person)
        : undefined
    const allowed =
      profile &&
      (!profile.locked ||
        (/^\d{4}$/.test(digits) &&
          (await site.unlock(person, digits)) === 'opened'))
    if (profile?.locked && allowed) await site.lock()
    const latest =
      allowed && (await latestCode(tvProfile(casa.household, person)))
    if (turn !== current) return
    close()
    button.textContent = !allowed
      ? 'Perfil indisponível. Tente novamente.'
      : latest
        ? 'Código · ' + latest.code
        : 'Sem código recente'
    button.onclick = close
    button.focus()
    timer = setTimeout(
      close,
      latest ? Math.min(30000, latest.expires - Date.now()) : 5000,
    )
  }
  close()
  return { button, close }
}
