// The page of a film or a series.
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { AppState, Text, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Choice, label, Ratings, ProfileAvatar } from './access'
import { device, network, pages, request, client, account } from './app-device'
import { type ShelfScreen } from './app-screens'
import { sessionAccess } from './app-shelves'
import { PLAYBACK_OFF, shelfPlay } from './app-viewing'
import { phoneAction } from './client'
import { DownloadAction } from './downloads'
import { cardInfo, withProgress } from './home'
import { clockText } from './live'
import { type PageFrame } from './page-frame'
import { BackLink } from './page-parts'
import { PlayLabel } from './play-action'
import { type Film } from './screens'
import { phoneDestination } from './send-to-phone'
import { afterFilm, type SessionAccess } from './session-access'
import { ShowEpisodes } from './show-episodes'
import { SuppliedChoice } from './supplied-choice'
import type { TellForm } from './tell'
import { TellButton, TellScreen } from './tell-session'
import type { RareActions } from './title-actions'
import { TitleHeader } from './title-header'
import { TitleSections } from './title-sections'
import { toast } from './toast'
import { type App } from './use-app'
import { ViewingChoices } from './viewing-choices'

/** A title: its play, her notes, the episodes and the sections. */
export function titlePage(
  app: App,
  screen: ShelfScreen,
  film: Film,
  frame: PageFrame,
) {
  const {
    afterDownload,
    back,
    household,
    library,
    playback,
    posterWidth,
    setScreen,
    setViewingRevision,
    viewingRevision,
  } = app
  const { shelf, search, profiles } = screen
  const plays = screen.playback !== false
  const { primary, viewers, attendees, chooser, playBody, view } = shelfPlay(
    app,
    screen,
  )
  const resume = shelf.unfinished?.find((item) => item.id === film.id)
  const sendToPhone = phoneDestination(
    household,
    primary.person,
    (words, run, landing) => (
      <Choice preferred={landing} onPress={run}>
        <Text className={label}>{words}</Text>
      </Choice>
    ),
    network,
  )
  // A season's stands beside its button, and under it once it opens.
  const sendSeason = phoneDestination(
    household,
    primary.person,
    (words, run, landing) => (
      <Choice preferred={landing} onPress={run}>
        <Text className={label}>{words}</Text>
      </Choice>
    ),
    network,
    (content, open) => (
      <View className={open ? 'w-full gap-2' : undefined}>{content}</View>
    ),
  )
  // On an episode's row, words alone: its picture plays it.
  const sendEpisode = phoneDestination(
    household,
    primary.person,
    (words, run, landing) => (
      <Choice quiet preferred={landing} onPress={run}>
        <Text className={label}>{words}</Text>
      </Choice>
    ),
    network,
  )
  const watched = (ratings: Record<string, number>) =>
    client
      .watched(film.id, attendees, ratings, film.title)
      .finally(() => setViewingRevision((r) => r + 1))
  const films = film.kind !== 'show' && plays
  const remove = (close: () => void) => () => {
    close()
    request('remover', { person: chooser.person, film: film.id }).then(
      () =>
        setScreen({
          ...screen,
          film: undefined,
          shelf: {
            ...shelf,
            unfinished: shelf.unfinished?.map((p) =>
              p.id === film.id ? { ...p, dismissed: true } : p,
            ),
          },
        }),
      () => toast('Não foi possível remover. Tente novamente.'),
    )
  }
  const rare: RareActions = (menu, close) => [
    films && (
      <DownloadAction
        key="baixar"
        client={client}
        mode="single"
        preferred={menu && device.television}
        title={device.television ? 'Baixar nesta TV' : 'Baixar'}
        description={film.title + ' · ' + viewers[0].name}
        save={({ quality, cellular }) =>
          afterDownload(
            () =>
              client.download(
                { quality, household, id: film.id, title: film.title },
                viewers,
                cellular,
              ),
            async () => {
              close()
              await library(viewers[0].person, viewers[0].name)
            },
          )
        }
      />
    ),
    films && device.television && sendToPhone(film.id),
    // A series offers it once: the file or the link is hers and is tied to
    // no Episode.
    !device.television && plays && <SuppliedChoice key="proprio" menu={menu} />,
    resume && cardInfo(resume).continuing && (
      <Choice key="remover" quiet={!menu} onPress={remove(close)}>
        <Text className={label}>Remover de Continuar assistindo</Text>
      </Choice>
    ),
  ]
  const wayBack = (
    <BackLink
      label={
        screen.fromSession
          ? 'Sessão'
          : screen.from
            ? 'Voltar'
            : search
              ? 'Resultados'
              : 'Catálogo'
      }
      onPress={back}
    />
  )
  return (
    <>
      <TitleSections
        title={film.title}
        group={viewers.length > 1}
        rare={rare}
        watched={film.kind === 'show' ? undefined : () => watched({})}
        registration={
          viewers.length > 1 && (
            <Ratings
              key={[film.id, ...attendees].join('/')}
              viewers={viewers}
              frame={(content, open) => (
                <View className={open ? 'w-full gap-2' : 'min-w-36 flex-1'}>
                  {content}
                </View>
              )}
              save={watched}
            />
          )
        }
        account={account}
        key={JSON.stringify([chooser.person, film.id])}
        revision={viewingRevision}
        name={chooser.name}
        listen={pages.listen}
        person={chooser.person}
        film={film.id}
        client={client}
        television={device.television}
        open={(card) => setScreen({ ...screen, film: card })}
      >
        {(page, actions, tabs, more) => {
          const header = (play?: ReactNode) => (
            <>
              {!device.television && (
                <View className="flex-row items-center justify-between">
                  {wayBack}
                  {more}
                </View>
              )}
              <TitleHeader
                film={film}
                card={withProgress(film, shelf.unfinished ?? [])}
                page={page}
                posterWidth={posterWidth}
                television={device.television}
                play={play}
                more={more}
                actions={actions}
              />
              {!plays && <Text className={label}>{PLAYBACK_OFF}</Text>}
              {afterFilm(playback, chooser.person, film.id) && (
                <PlaybackResponse
                  key={film.id + chooser.person}
                  shelf={screen}
                  film={film}
                />
              )}
              {viewers.length > 1 && (
                <View className="flex-row items-center gap-2">
                  <ProfileAvatar
                    profile={chooser}
                    size={32}
                    origin={device.origin}
                  />
                  <Text className={label}>Quem escolhe · {chooser.name}</Text>
                </View>
              )}
            </>
          )
          const choices = screen.viewers.length === 1 &&
            viewers.length === 1 &&
            primary.person === chooser.person && (
              <ViewingChoices
                key={primary.person + viewingRevision}
                person={primary.person}
                request={network}
              />
            )
          return (
            <>
              {film.kind === 'show' ? (
                <ShowEpisodes
                  paired={
                    device.television && plays
                      ? (season, id) =>
                          (id ? sendEpisode : sendSeason)(film.id, season, id)
                      : undefined
                  }
                  lookupCode={screen.film?.lookupCode}
                  reveal={frame.reveal}
                  key={film.id}
                  show={film.id}
                  seriesImage={film.backdrop || film.poster}
                  resume={resume}
                  // A Casa that does not play (#2610) offers no
                  // download: the notice stands in for it.
                  download={(target) =>
                    plays && (
                      <DownloadAction
                        key={
                          'episodes' in target ? target.number : target.episode
                        }
                        client={client}
                        description={[
                          film.title,
                          viewers[0].name,
                          ...('episodes' in target
                            ? target.episodes
                            : [target]
                          ).map((item) => item.code),
                        ].join(' · ')}
                        mode={'episodes' in target ? 'season' : 'single'}
                        title={
                          'episodes' in target
                            ? 'Baixar temporada ' + target.number
                            : 'Baixar ' + target.code
                        }
                        short={
                          'episodes' in target
                            ? 'Baixar temporada inteira'
                            : undefined
                        }
                        icon={!('episodes' in target)}
                        save={async ({ quality, cellular }) => {
                          const { person, name } = viewers[0]
                          await afterDownload(
                            () =>
                              client.downloadEpisodes(
                                viewers,
                                { ...film, household },
                                'episodes' in target
                                  ? target.episodes
                                  : [target],
                                quality,
                                cellular,
                              ),
                            () => library(person, name),
                          )
                        }}
                      />
                    )
                  }
                  profiles={profiles}
                  viewerProgress={page?.viewerProgress}
                  chooser={chooser}
                  header={(play) => (
                    <>
                      {header(play)}
                      {choices}
                    </>
                  )}
                  actions={tabs}
                  initialAttendees={attendees}
                  play={(episode, attendees) =>
                    view(film.id, episode, attendees)
                  }
                  getReady={(episode, attendees) =>
                    plays && (
                      <GetReady body={playBody(film.id, episode, attendees)} />
                    )
                  }
                />
              ) : (
                <>
                  {plays && <GetReady body={playBody(film.id)} />}
                  {header(
                    plays && (
                      <Choice primary preferred onPress={() => view(film.id)}>
                        <PlayLabel>
                          {!device.television
                            ? phoneAction(
                                playback,
                                chooser.person,
                                film.id,
                                shelf.unfinished,
                              )
                            : resume?.position
                              ? 'Continuar de ' + clockText(resume.position)
                              : 'Assistir nesta TV'}
                        </PlayLabel>
                      </Choice>
                    ),
                  )}
                  {!device.television && film.synopsis && (
                    <Text numberOfLines={6} className="text-body-l text-fg">
                      {film.synopsis}
                    </Text>
                  )}
                  {choices}
                  {tabs}
                </>
              )}
              {film.kind === 'show' && film.synopsis && (
                <Text
                  numberOfLines={device.television ? 4 : 6}
                  className="text-body-l text-fg"
                >
                  {film.synopsis}
                </Text>
              )}
            </>
          )
        }}
      </TitleSections>
    </>
  )
}

const leaveReady = () => () => {
  device.prepare(null)
}

/** A title page she stays on gets the play of its main button ready (#2803).
 * On the phone a page she opens over it leaves it mounted (#2755), so it is
 * the focus, not the mount, that says whether she is on it. */
function GetReady({ body }: { body: string }) {
  useFocusEffect(
    useCallback(() => {
      let timer = setTimeout(() => device.prepare(body), 1000)
      // What waited closed when the app left the screen.
      const back = AppState.addEventListener('change', (state) => {
        clearTimeout(timer)
        if (state === 'active')
          timer = setTimeout(() => device.prepare(body), 1000)
      })
      return () => {
        clearTimeout(timer)
        back.remove()
      }
    }, [body]),
  )
  useFocusEffect(leaveReady)
  return null
}

function PlaybackResponse({ shelf, film }: { shelf: ShelfScreen; film: Film }) {
  const [match, setMatch] = useState<{ access: SessionAccess; id: string }>()
  const [form, setForm] = useState<TellForm>()
  const [told, tell] = useState(false)
  useEffect(() => {
    let active = true
    async function find() {
      const access = shelf.fromSession?.access ?? (await sessionAccess(shelf))
      const id =
        shelf.fromSession?.id ??
        (await access.sessions()).find((s) => !s.told && s.film === film.id)?.id
      if (active && id) setMatch({ access, id })
    }
    void find().catch(() => undefined)
    return () => {
      active = false
    }
  }, [shelf, film.id])
  if (!match) return null
  if (told) return <Text className={label}>Sessão contada.</Text>
  return form ? (
    <TellScreen
      access={match.access}
      session={match.id}
      form={form}
      film={{
        id: film.id,
        title: film.title,
        ...(film.year && { year: film.year }),
        ...(film.poster && { poster: film.poster }),
      }}
      television={device.television}
      done={() => tell(true)}
      close={() => setForm(undefined)}
    />
  ) : (
    <TellButton access={match.access} session={match.id} open={setForm} />
  )
}
