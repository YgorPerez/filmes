import { createFileRoute } from '@tanstack/react-router'
import { readAudioProfile } from '#/content/people'
import { PlaybackSettings } from '#/ui/audio-profile-page'
import { savesAnswered } from '#/ui/preference-saves'
import { onReadAgain } from '#/ui/read-again'

export const Route = createFileRoute('/_owner/reproducao')({
  // The loader's server function checks it.
  validateSearch: (search: { pessoa?: string }) => search,
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: async (page) => {
    await savesAnswered(page)
    return readAudioProfile({ data: page.deps.pessoa })
  },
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
