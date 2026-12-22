import { createFileRoute } from '@tanstack/react-router'
import {
  correctionAttendees,
  isFeedbackRefusal,
} from '#/content/session-request'
import {
  readFeedbackCorrection,
  readFeedbackPage,
  withCorrection,
} from '#/content/sessions'
import { readSessions, toldSession } from '#/content/sessions'
import { FeedbackScreen } from '#/ui/operations'

export const Route = createFileRoute('/_owner/sessoes/$sessao/contar')({
  validateSearch: (search) => ({
    erro: isFeedbackRefusal(search.erro) ? search.erro : undefined,
    // Correct a told Session (#344): the form, filled with what was told.
    corrigir: search.corrigir === 'sim' ? ('sim' as const) : undefined,
    presentes: correctionAttendees(search.presentes),
  }),
  loaderDeps: ({ search }) => ({
    corrigir: search.corrigir,
    presentes: search.presentes,
  }),
  loader: async ({ params, deps }) => {
    const [opened, correction] = await Promise.all([
      readFeedbackPage({ data: params.sessao }),
      deps.corrigir
        ? readFeedbackCorrection({
            data: { session: params.sessao, attendees: deps.presentes },
          })
        : null,
    ])
    // A Feedback only Como foi wrote is told again on the open form,
    // which merges with it (#1074).
    const partial =
      correction === null && opened === 'unknown'
        ? await readFeedbackCorrection({ data: { session: params.sessao } })
        : null
    const form = withCorrection(
      opened,
      correction ??
        (typeof partial === 'object' && partial?.partial === true
          ? partial
          : null),
    )
    // No open Session by that id: a told one says what they saw (#272).
    const told =
      form.page === 'unknown'
        ? toldSession(await readSessions({ data: false }), params.sessao)
        : undefined
    return { ...form, told }
  },
  component: FeedbackRoute,
})

function FeedbackRoute() {
  const { sessao } = Route.useParams()
  const { erro, presentes } = Route.useSearch()
  const data = Route.useLoaderData()
  return (
    <FeedbackScreen
      session={sessao}
      page={data.page}
      refusal={erro}
      film={'film' in data ? data.film : undefined}
      upTo={'upTo' in data ? data.upTo : undefined}
      nothing={'nothing' in data && data.nothing}
      draft={data.draft}
      told={data.told}
      correcting={data.correcting}
      editAttendees={
        presentes !== undefined && (data.correcting || 'merging' in data)
      }
    />
  )
}
