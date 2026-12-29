import { createFileRoute } from '@tanstack/react-router'
import { PlaybackSettings } from '#/ui/audio-profile-page'
import { readPreferences } from '#/ui/preference-saves'
import { onReadAgain } from '#/ui/read-again'

export const Route = createFileRoute('/_owner/reproducao')({
  // The loader's server function checks it.
  validateSearch: (search: { pessoa?: string }) => search,
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: readPreferences,
  shouldReload: onReadAgain,
  component: AudioProfileRoute,
})

function AudioProfileRoute() {
  return (
    <PlaybackSettings
      profile={Route.useLoaderData()}
      other={!!Route.useSearch().pessoa}
    />
  )
}
