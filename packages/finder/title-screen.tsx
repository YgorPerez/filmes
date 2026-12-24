// The page of a film or a series.
import { REMOVE_CONTINUE } from './remove-continue'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { AppState, Text, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Choice, label, Ratings, ProfileAvatar } from './access'
import { device, network, pages, request, client, account } from './app-device'
import { playOnTv, useTvOpen } from './app-remote'
import { type ShelfScreen } from './app-screens'
import { sessionAccess } from './app-shelves'
import { PLAYBACK_OFF, shelfPlay } from './app-viewing'
import { phoneAction, type Episode, type Profile } from './client'
import { DownloadAction } from './downloads'
import { EPISODE_MENU } from './episode-marks'
import { cardInfo, withProgress } from './home'
import { Brand } from './cinema'
import { clockText } from './live'
import { type PageFrame } from './page-frame'
import { BackLink } from './page-parts'
import { PlayLabel } from './play-action'
import { PlayRow } from './play-row'
import { type Film } from './screens'
import { phoneDestination } from './send-to-phone'
import { afterFilm, type SessionAccess } from './session-access'
import { ShowEpisodes } from './show-episodes'
import { SuppliedChoice } from './supplied-choice'
import type { TellForm } from './tell'
import { TellButton, TellScreen } from './tell-session'
import type { RareActions } from './title-actions'
import { TitleHeader } from './title-header'
import { filledFilm } from './title-page'
import { TABS_ROOM } from './title-scroll'
import { TitleSections } from './title-sections'
import { toast } from './toast'
import { TvAction } from './tv-action'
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
    goHome,
    library,
    pageRoom,
    phone,
    playback,
    playbackTerms,
    posterWidth,
    rail,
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
  // In an episode's sheet, one of its actions.
  const sendEpisode = phoneDestination(
    household,
    primary.person,
    (words, run, landing) => (
      <Choice preferred={landing} onPress={run}>
        <Text className={label}>{words}</Text>
      </Choice>
    ),
    network,
  )
  /** `leave`: closes the sheet of the episode it is in. */
  const onTv =
    !device.television && plays
      ? (episode?: Episode, leave?: () => void) => (
          <WatchOnTv
            film={film}
            episode={episode}
            leave={leave}
            // Her Termos de reprodução (#2611) are asked here, before the
            // TV plays as her.
            before={(play) =>
              playbackTerms.ask(household, [screen.chooser.person], play)
            }
          />
        )
      : undefined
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
      () => toast(REMOVE_CONTINUE.failed),
    )
  }
  const rare: RareActions = (menu, close) => [
    films && (
      <DownloadAction
        key="baixar"
        client={client}
        mode="single"
        preferred={menu && device.television}
        title={device.television ? 'Baixar nesta TV' : EPISODE_MENU.toPhone}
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
    // A series offers it in the sheet of each episode (#2977).
    films && !device.television && (
      <SuppliedChoice key="proprio" inSheet={menu} />
    ),
    resume && cardInfo(resume).continuing && (
      <Choice key="remover" onPress={remove(close)}>
        <Text className={label}>{REMOVE_CONTINUE.remove}</Text>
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
              : 'Voltar'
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
        show={film.kind === 'show'}
        // The TV's header has a film's, beside its poster.
        synopsis={
          device.television && film.kind !== 'show'
            ? null
            : (film.synopsis ?? undefined)
        }
        room={pageRoom('film')}
        // Back from it brings her here again.
        open={(card) =>
          setScreen({
            ...screen,
            film: card,
            from: screen,
            fromSession: undefined,
          })
        }
        askSimilar={() => app.askSimilar(screen, film)}
      >
        {({ page, actions, more, draw, openTab }) => {
          // A series' wide image comes with its page (#3178): the player opens on it.
          const wide = {
            ...filledFilm(film, page),
            backdrop: film.backdrop ?? page?.about.backdrop,
          }
          const header = (play?: ReactNode) => (
            <>
              {!phone && !rail && <Brand onHome={goHome} />}
              {!device.television && (
                <View className="flex-row items-center justify-between">
                  {wayBack}
                  {more}
                </View>
              )}
              <TitleHeader
                film={wide}
                card={withProgress(wide, shelf.unfinished ?? [])}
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
          return film.kind === 'show' ? (
            <ShowEpisodes
              lookupCode={screen.film?.lookupCode}
              reveal={(node) =>
                frame.reveal(node, device.television ? 0 : TABS_ROOM)
              }
              // Another episode asked for opens its season anew.
              key={film.id + (screen.film?.lookupCode ?? '')}
              show={film.id}
              seriesImage={wide.backdrop || wide.poster}
              resume={resume}
              // A Casa that does not play (#2610) offers no
              // download: the notice stands in for it.
              download={(season) =>
                plays && (
                  <>
                    {device.television && sendSeason(film.id, season.number)}
                    <EpisodesDownload
                      key={season.number}
                      app={app}
                      film={film}
                      viewers={viewers}
                      episodes={season.episodes}
                      season={season.number}
                    />
                  </>
                )
              }
              more={
                plays
                  ? (item, { close, first }) => (
                      <>
                        {onTv?.(item, close)}
                        <EpisodesDownload
                          app={app}
                          film={film}
                          viewers={viewers}
                          episodes={[item]}
                          first={first}
                          leave={close}
                        />
                        {device.television ? (
                          sendEpisode(film.id, item.season, item.episode)
                        ) : (
                          <SuppliedChoice inSheet />
                        )}
                      </>
                    )
                  : undefined
              }
              profiles={profiles}
              viewerProgress={page?.viewerProgress}
              chooser={chooser}
              open={() => openTab('episodes')}
              layout={({ play, under, episodes }) =>
                draw(
                  <>
                    {header(play)}
                    {choices}
                    {under}
                  </>,
                  episodes,
                )
              }
              initialAttendees={attendees}
              onTv={onTv}
              play={(episode, attendees) =>
                view(film.id, episode, attendees, wide)
              }
              getReady={(episode, attendees) =>
                plays && (
                  <GetReady
                    body={playBody(film.id, episode, attendees, wide)}
                  />
                )
              }
            />
          ) : (
            draw(
              <>
                {plays && <GetReady body={playBody(film.id)} />}
                {header(
                  plays && (
                    <PlayRow
                      tv={onTv?.()}
                      play={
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
                      }
                    />
                  ),
                )}
                {choices}
              </>,
            )
          )
        }}
      </TitleSections>
    </>
  )
}

/** Assistir na TV (#3037), while a TV that remembers this phone is open. */
function WatchOnTv({
  film,
  episode,
  leave,
  before,
}: {
  film: Film
  episode?: Episode
  /** Closes the sheet it is in: what it asks opens over the page. */
  leave?: () => void
  before: (play: () => void) => void
}) {
  if (!useTvOpen()) return null
  const title = episode
    ? {
        film: film.id,
        episodeId: episode.episode,
        season: episode.season,
        episode: episode.number,
      }
    : { film: film.id }
  const name = [film.title, episode?.code].filter(Boolean).join(' · ')
  return (
    <TvAction
      play={() => {
        leave?.()
        before(() => playOnTv(title, name))
      }}
    />
  )
}

/** Downloads a season, or an episode from its sheet, and opens Downloads. */
function EpisodesDownload({
  app,
  film,
  viewers,
  episodes,
  season,
  first,
  leave,
}: {
  app: App
  film: Film
  viewers: Profile[]
  episodes: readonly Episode[]
  /** The whole of it. */
  season?: number
  first?: boolean
  /** Closes the sheet it is in: Downloads opens under it. */
  leave?: () => void
}) {
  const { afterDownload, household, library } = app
  const { person, name } = viewers[0]
  return (
    <DownloadAction
      client={client}
      preferred={first}
      description={[
        film.title,
        name,
        ...episodes.map((item) => item.code),
      ].join(' · ')}
      mode={season === undefined ? 'single' : 'season'}
      title={
        season === undefined
          ? device.television
            ? EPISODE_MENU.toTv
            : EPISODE_MENU.toPhone
          : 'Baixar temporada ' + season
      }
      short={season === undefined ? undefined : 'Baixar temporada'}
      save={async ({ quality, cellular }) => {
        await afterDownload(
          () =>
            client.downloadEpisodes(
              viewers,
              { ...film, household },
              episodes,
              quality,
              cellular,
            ),
          () => {
            leave?.()
            return library(person, name)
          },
        )
      }}
    />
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
