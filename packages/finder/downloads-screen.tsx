// Downloads: whose they are, the PIN and the films kept.
import { memo } from 'react'
import { Text } from 'react-native'
import { Choice, label, PinPrompt } from './access'
import { button, signOut } from './app-buttons'
import { device, client, receiver, home } from './app-device'
import { type Screen } from './app-screens'
import { askedNow, startOrResume } from './app-start-intent'
import { body } from './cinema'
import { downloadPlace, type Download } from './client'
import { Library, DownloadAction, DownloadDestination } from './downloads'
import { BackLink, PageTitle } from './page-parts'
import { PhoneInbox } from './phone-inbox'
import { type Pages } from './use-app'

/** The profiles with downloads on this device. */
export const DownloadsPage = memo(function DownloadsPage({
  back,
  lastShelf,
  launchPhone,
  library,
  open,
  screen,
  setPlayback,
  setScreen,
  viewer,
}: Pages['saved'] & { screen: Extract<Screen, { kind: 'downloads' }> }) {
  return (
    <>
      {viewer !== undefined && !device.television && (
        <BackLink label={screen.menu && 'Você'} onPress={back} />
      )}
      <PageTitle>Downloads</PageTitle>
      <DownloadDestination client={client} />
      <DownloadAction
        client={client}
        mode="edit"
        title="Preferências de download"
        preferred={!screen.profiles.length}
      />
      {!!screen.profiles.length && (
        <Text className={body}>
          Escolha um perfil para assistir sem internet.
        </Text>
      )}
      {screen.profiles.map(({ person, name, locked }, index) => (
        <Choice
          key={person}
          preferred={index === 0}
          onPress={() =>
            locked
              ? setScreen({ kind: 'unlock', name, person, menu: screen.menu })
              : void library(person, name, screen.menu)
          }
        >
          <Text className={label}>
            {name}
            {locked ? ' · PIN' : ''}
          </Text>
        </Choice>
      ))}
      {!screen.profiles.length && (
        <Text className={label}>
          Seus títulos e episódios vão aparecer aqui quando você baixar um
          título.
        </Text>
      )}
      {screen.revoked && (
        <Text className={label}>
          Este aparelho foi desconectado. Você ainda pode assistir aos
          downloads. Para entrar de novo, saia deste aparelho.
        </Text>
      )}
      {/* Opened from Você, the tabs lead to the Catálogo and Este aparelho
          signs out; a phone without its Casa has only this page. */}
      {(!screen.menu || screen.revoked) && (
        <>
          {button(
            'Abrir catálogo online',
            () =>
              void open(
                device.television ? home : (current) => launchPhone(current),
                {
                  shelves: true,
                },
              ),
          )}
          {signOut({ open, lastShelf, setPlayback }, viewer)}
        </>
      )}
    </>
  )
})

/** The PIN of a profile's downloads. */
export const UnlockPage = memo(function UnlockPage({
  downloadsFrom,
  library,
  screen,
}: Pages['unlock'] & { screen: Extract<Screen, { kind: 'unlock' }> }) {
  return (
    <PinPrompt
      profile={screen}
      unlock={client.unlockDownloads}
      television={device.television}
      done={() => library(screen.person, screen.name, screen.menu)}
      cancel={() => downloadsFrom(screen.menu)}
    />
  )
})

/** A profile's downloads. */
export const LibraryPage = memo(function LibraryPage({
  afterDownload,
  downloadsFrom,
  household,
  library,
  screen,
  unfinished,
  viewer,
}: Pages['library'] & { screen: Extract<Screen, { kind: 'library' }> }) {
  const place = (film: Download) =>
    downloadPlace(film, viewer === screen.person ? unfinished : undefined)
  return (
    <>
      <BackLink label="Downloads" onPress={() => downloadsFrom(screen.menu)} />
      {!device.television && household && (
        <PhoneInbox
          receiver={receiver}
          key={screen.person}
          household={household}
          person={screen.person}
          name={screen.name}
          films={screen.films}
        />
      )}
      <Library
        name={screen.name}
        films={screen.films}
        continuing={(film) => place(film) > 0}
        discard={(id, saved) =>
          client.discardDownload(screen.person, id, saved)
        }
        retry={(id) =>
          afterDownload(
            () => client.retry(screen.person, id),
            () => library(screen.person, screen.name, screen.menu),
          )
        }
        play={(film) =>
          device.view(
            JSON.stringify(
              askedNow(
                {
                  offline: true,
                  person: screen.person,
                  film: film.id,
                  position: place(film),
                },
                startOrResume(place(film)),
              ),
            ),
          )
        }
      >
        <DownloadDestination
          client={client}
          key={screen.films.filter((film) => !film.progress).length}
        />
      </Library>
    </>
  )
})
