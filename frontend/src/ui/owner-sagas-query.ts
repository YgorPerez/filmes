import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { ownerSagaAction } from '#/content/owner-saga-address'
import { readOwnerSagaCards, readOwnerSagaFilms } from '#/content/owner-sagas'
import type { SagaReaders } from '#/content/sagas'

export function useOwnerSagas(person?: string) {
  const back = useRouterState({ select: (state) => state.location.href })
  const best = useQuery({
    queryKey: ['saga-cards'],
    queryFn: () => readOwnerSagaCards({ data: { query: null } }),
    staleTime: 5 * 60_000,
  })
  const readers: SagaReaders = {
    search: (query) => readOwnerSagaCards({ data: { query } }),
    films: (saga) => readOwnerSagaFilms({ data: { saga, person } }),
  }
  return {
    sagas: best.data ?? null,
    loading: best.isPending,
    readers,
    action: ownerSagaAction(back, person),
  }
}
