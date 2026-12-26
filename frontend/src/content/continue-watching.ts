import { siteFetch } from '@filmes/finder/web-profile'

// Remover de Continuar assistindo from her own browser (#2030): the same removal the APK makes (`/api/tv/remover`,
// `dismissPlayback`), so the TV's row drops the title too, until a new position report brings it back.

/** Takes `film` out of her Continuar assistindo in Casa `household`; true
 * once the server did. */
export async function removeFromContinue({
  household,
  film,
}: {
  household?: string
  film: string
}) {
  if (!household) return false
  const response = await siteFetch('/api/tv/remover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, film }),
  }).catch(() => null)
  return Boolean(response?.ok)
}
