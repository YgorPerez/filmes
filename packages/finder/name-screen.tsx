// The page of a person in the app (#4518): what opens from it, around the page itself (`name-view.tsx`).
import { memo, useCallback } from 'react'
import { client, device } from './app-device'
import type { NameScreen } from './app-screens'
import { shelfPlay } from './app-viewing'
import { NameView } from './name-view'
import { pageCards } from './page-card'
import type { Film } from './screens'
import type { Pages } from './use-app'
import { useNameTitles } from './use-name-titles'
import { posterGrid } from './viewport'

export const NamePage = memo(function NamePage({
  screen,
  ...app
}: Pages['name'] & { screen: NameScreen }) {
  const { askWith, back, posterSize, setScreen, width } = app
  const { id, name, photo, filters, picked, back: under } = screen
  const { television } = device
  const { person } = under.chooser
  const asked = {
    person,
    name: id,
    attendees: shelfPlay(app, under).attendees,
    filters,
  }
  const read = useNameTitles(asked, screen.held)
  const who = JSON.stringify(asked)
  const biography = useCallback(
    () => client.nameBiography(JSON.parse(who) as typeof asked),
    [who],
  )
  const posters = posterGrid(width, television, posterSize)
  const open = (film: Film) => {
    // The title she came from is under this page.
    if (film.id === under.film?.id) return back()
    setScreen({
      ...under,
      film,
      fromSession: undefined,
      // Back from it brings her here again: the TV mounts the page anew.
      from: television
        ? { ...screen, picked: film.id, held: read.titles }
        : screen,
    })
  }
  return (
    <NameView
      television={television}
      name={name}
      photo={photo}
      filters={filters}
      read={read}
      posters={posters}
      picked={picked}
      card={pageCards({ app, shell: under, posters, open })}
      back={back}
      ask={(id, name) => askWith(screen, id, name)}
      biography={biography}
      apply={(filters) =>
        setScreen({ ...screen, filters, picked: undefined, held: undefined })
      }
    />
  )
})
