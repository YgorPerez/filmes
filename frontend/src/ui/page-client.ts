import { QueryClient, QueryClientContext } from '@tanstack/react-query'
import { useContext } from 'react'

/** Where nothing provides a client (a story, a test), the page's own. */
let fallback: QueryClient | null = null

const fallbackClient = () =>
  (fallback ??= new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }))

/** The client a title's page reads by, on its own and in a sheet. */
export const usePageClient = () =>
  useContext(QueryClientContext) ?? fallbackClient()
