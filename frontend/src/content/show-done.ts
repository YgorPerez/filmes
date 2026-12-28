import type { ShowDone } from './person-action'
import type { ShowSearch } from './show-search'

/** `showSearch` read back as what happened; undefined for none. */
export function readShowDone(search: ShowSearch): ShowDone | undefined {
  const { serie: show, resultado, marcados } = search
  if (show === undefined || resultado === undefined) return undefined
  if (resultado === 'desfeito') return { kind: 'undone', show }
  if (resultado === 'avaliado') return { kind: 'rated', show }
  if (resultado === 'recusado') return { kind: 'refused', show }
  return {
    kind: 'marked',
    show,
    ...(search.recibo && { receipt: search.recibo }),
    episodes: marcados ? marcados.split(',') : [],
  }
}
