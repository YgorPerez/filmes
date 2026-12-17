// Remover de Continuar assistindo from her own browser (#2030): the same removal the APK makes (`/api/tv/remover`,
// `dismissPlayback`), so the TV's row drops the title too, until a new position report brings it back.

/** What the removal says, on the home's cards and the film page. */
export const REMOVE_CONTINUE = {
  remove: 'Remover de Continuar assistindo',
  done: 'Removido de Continuar assistindo.',
  failed: 'Não foi possível remover. Tente novamente.',
  options: (title: string) => 'Opções: ' + title,
}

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
  const response = await fetch('/api/tv/remover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, film }),
  }).catch(() => null)
  return Boolean(response?.ok)
}
