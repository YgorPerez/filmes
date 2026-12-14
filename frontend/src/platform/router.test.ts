import { expect, it } from 'vite-plus/test'
import { getRouter } from '../router'
import { ownerQuery } from '#/content/owner'

it('isolates the owner and preloaded data between SSR requests', () => {
  const first = getRouter().options.context.queryClient
  const next = getRouter().options.context.queryClient
  first.setQueryData(ownerQuery.queryKey, { person: 'bruno' })
  expect(next.getQueryData(ownerQuery.queryKey)).toBeUndefined()
  expect(first.getQueryData(ownerQuery.queryKey)).toEqual({ person: 'bruno' })
  first.clear()
})
