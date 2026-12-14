import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit } from './mutation-call'
import { context } from './mutation-context'

const cloneInput = input({ id: 'id' })
const cloneMutation = createServerFn({ method: 'POST' })
  .validator(cloneInput.validate)
  .handler(async ({ data }) => {
    const { serveClone } = await import('#/platform/lists')
    return serveClone(context(data))
  })
export const cloneSubmit = submit(cloneMutation, cloneInput.read)

const createInput = input({ title: 'titulo' })
const createMutation = createServerFn({ method: 'POST' })
  .validator(createInput.validate)
  .handler(async ({ data }) => {
    const { serveCreate } = await import('#/platform/lists')
    return serveCreate(context(data))
  })
export const createSubmit = submit(createMutation, createInput.read)

const removeInput = input({ id: 'id' })
const removeMutation = createServerFn({ method: 'POST' })
  .validator(removeInput.validate)
  .handler(async ({ data }) => {
    const { serveRemove } = await import('#/platform/lists')
    return serveRemove(context(data))
  })
export const removeSubmit = submit(removeMutation, removeInput.read)

const saveInput = input(
  {
    id: 'id',
    title: 'titulo',
    description: 'descricao',
    ranked: 'numerada',
    visibility: 'visibilidade',
    query: 'buscar',
    move: 'mover',
    remove: 'tirar',
    search: 'buscar-catalogo',
    key: 'tecla',
    searched: 'buscado',
  },
  { films: 'filme', notes: 'nota' },
)
const saveMutation = createServerFn({ method: 'POST' })
  .validator(saveInput.validate)
  .handler(async ({ data }) => {
    const { serveSave } = await import('#/platform/lists')
    return serveSave(context(data))
  })
export const saveSubmit = submit(saveMutation, saveInput.read)
