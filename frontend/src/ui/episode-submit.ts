import { useRef, useState } from 'react'
import { showActionSubmit } from '#/content/show-action'

/** Marks episodes once, however many times she presses. With `saved`, the mark
 * is in and only the page it came back to did not load. */
export function useEpisodeSubmit(onSaved: () => void) {
  const requestId = useRef<string | null>(null)
  const [saved, setSaved] = useState<string>()

  const submit = async (address: string, form: FormData) => {
    if (!requestId.current) requestId.current = crypto.randomUUID()
    form.set('operacao', requestId.current)
    const result = await showActionSubmit(address, form)
    if (
      'to' in result &&
      typeof result.to === 'string' &&
      result.to.includes('resultado=marcado')
    ) {
      setSaved(result.to)
      onSaved()
    }
    return result
  }
  return { saved, submit }
}
