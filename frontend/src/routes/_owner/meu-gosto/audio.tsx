import { createFileRoute, redirect } from '@tanstack/react-router'
import { AUDIO_PROFILE_PATH } from '#/content/paths'

// Keep bookmarks, keeper links and the phone's PIN link working.
export const Route = createFileRoute('/_owner/meu-gosto/audio')({
  beforeLoad: ({ location }) => {
    throw redirect({
      href:
        AUDIO_PROFILE_PATH +
        location.searchStr +
        (location.hash ? '#' + location.hash : ''),
      replace: true,
    })
  },
})
