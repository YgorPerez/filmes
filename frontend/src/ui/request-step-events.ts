import type { KeyboardEvent } from 'react'
import type { StepFlow } from './request-steps'

/** Enter on a step goes on, never opens the Session: in the sentence it
 * reads it, and the searches keep their own Enter (#1480). */
export function stepEnter(flow: StepFlow) {
  return (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || flow.screen === 'resumo') return
    const target = event.target as HTMLElement
    if (!(target instanceof HTMLInputElement)) return
    if (target.name === 'buscar' || target.name === 'pessoa-nova') return
    if (target.getAttribute('role') === 'combobox') return
    event.preventDefault()
    if (target.name === 'pedido')
      target.form
        ?.querySelector<HTMLButtonElement>('button[name="ler"]')
        ?.click()
    else flow.next()
  }
}
