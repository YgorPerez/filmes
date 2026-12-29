import { createFileRoute } from '@tanstack/react-router'
import { toWatchFields, type ToWatchFields } from '@filmes/finder/to-watch'
import { removeFromContinue } from '#/content/continue-watching'
import { readTracking, saveTracking } from '#/content/to-watch'
import { homeSends, shelvesKey } from '#/ui/last-shelves'
import { LoadFailed } from '#/ui/lost-page'
import { pendingShape } from '#/ui/page-pending'
import { PageSkeleton } from '#/ui/page-skeleton'
import { loadToWatch, useToWatch } from '#/ui/to-watch-queries'
import { ToWatchScreen } from '#/ui/to-watch'

// Para ver (#3683, #3539): what the profile in use still has to watch, a page of the engine's cursor at a time. The
// filters and the order are the address's, so a link has them and Back finds them.
export const Route = createFileRoute('/_owner/para-ver')({
  loader: ({ context, location }) =>
    loadToWatch(context.queryClient, toWatchFields(location.search)),
  component: ToWatchRoute,
  pendingComponent: pendingShape('grid'),
})

function ToWatchRoute() {
  // Read here, not in a `validateSearch`: the entry chunk would carry it.
  const fields = toWatchFields(Route.useSearch())
  const { owner, queryClient } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  const { list, failed, page, leave, readAgain } = useToWatch(fields)
  if (list === null || failed)
    return failed ? <LoadFailed /> : <PageSkeleton shape="grid" />
  return (
    <ToWatchScreen
      page={page}
      fields={fields}
      pending={list.pending}
      onFields={(next: ToWatchFields) =>
        void navigate({ search: next, replace: true, resetScroll: false })
      }
      more={list}
      sends={homeSends(queryClient, owner.person)}
      tracking={{
        read: (show) => readTracking({ data: { person: owner.person, show } }),
        async save(show, episode, through, requestId) {
          const person = owner.person
          if (
            !(await saveTracking({
              data: { person, show, episode, through, requestId },
            }))
          )
            throw new Error('Mark refused')
          queryClient.removeQueries({ queryKey: shelvesKey(person) })
          void queryClient.invalidateQueries({ refetchType: 'none' })
        },
      }}
      onLeave={(film) => void leave(film)}
      onReadAgain={() => void readAgain()}
      onRemove={({ id, household }) =>
        removeFromContinue({ film: id, household })
      }
    />
  )
}
