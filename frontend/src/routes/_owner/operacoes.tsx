import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  consultSql,
  isOperationsNotice,
  isOperationsRefusal,
} from '#/content/operations'
import {
  askPlaybackReport,
  readEvaluationPanel,
  readReplayJob,
  type PlaybackQuestion,
} from '#/content/operations-page'
import { readPlatformKeyStatuses } from '#/content/platform-keys'
import { readFlagsQueue } from '#/content/profile-reads'
import { moderationSearch } from '#/content/moderation-search'
import { FailuresSection } from '#/ui/failure-report-screen'
import { FlagsQueue, Operations } from '#/ui/operations'
import { AddonsSection } from '#/ui/operations-addons'
import { DiagnosticSection } from '#/ui/operations-diagnostic'
import { PlatformKeysSection } from '#/ui/operations-keys'
import { PlaybackSection } from '#/ui/operations-playback'
import { SpeedSection } from '#/ui/operations-speed'
import { ModerationStatus } from '#/ui/profile'

// Only an admin Dono: for anyone else the page does not exist. The server
// functions refuse a non-admin on their own.
export const Route = createFileRoute('/_owner/operacoes')({
  validateSearch: (search) => ({
    sql: consultSql(search.sql),
    feito: isOperationsNotice(search.feito) ? search.feito : undefined,
    erro: isOperationsRefusal(search.erro) ? search.erro : undefined,
    // The answers to the Denúncias (#604).
    ...moderationSearch(search),
  }),
  loaderDeps: ({ search }) => ({ sql: search.sql }),
  beforeLoad: ({ context }) => {
    if (!context.owner.admin) throw notFound()
  },
  // A post loads the page again itself, once (`useMutationSubmit`), the shell's
  // strip of a failing push with it.
  loader: async ({ deps }) => {
    const [
      {
        readAddonStatuses,
        readFailures,
        readOperationsPage,
        readPageSpeeds,
        readPlaybackHouseholds,
      },
      { readPlatformKeys },
    ] = await Promise.all([
      import('#/content/operations-page'),
      import('#/content/platform-keys'),
    ])
    const [page, flags, households, failures, keys, speeds, addons] =
      await Promise.all([
        readOperationsPage({ data: deps }),
        readFlagsQueue(),
        readPlaybackHouseholds(),
        readFailures(),
        readPlatformKeys(),
        readPageSpeeds(),
        readAddonStatuses(),
      ])
    return { page, flags, households, failures, keys, speeds, addons }
  },
  component: OperationsPage,
})

const askQuestion = (data: PlaybackQuestion) => askPlaybackReport({ data })

function OperationsPage() {
  const search = Route.useSearch()
  const { page, flags, households, failures, keys, speeds, addons } =
    Route.useLoaderData()
  const loadedAt = Route.useMatch({ select: (match) => match.updatedAt })
  return (
    <Operations
      page={page}
      notice={search.feito}
      refusal={search.erro}
      readEvaluation={readEvaluationPanel}
      readReplay={readReplayJob}
    >
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      <FailuresSection failures={failures} />
      <SpeedSection speeds={speeds} />
      <DiagnosticSection ask={askQuestion} />
      <FlagsQueue flags={flags} />
      <PlatformKeysSection
        keys={keys}
        loadedAt={loadedAt}
        readStatuses={readPlatformKeyStatuses}
        notice={search.feito}
        refusal={search.erro}
      />
      <AddonsSection addons={addons} />
      <PlaybackSection
        households={households}
        notice={search.feito}
        refusal={search.erro}
      />
    </Operations>
  )
}
