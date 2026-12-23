// The page of a film or a series.
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { AppState, Text, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Choice, label, Ratings, ProfileAvatar } from './access'
import { device, network, pages, request, client, account } from './app-device'
import { playOnTv, useTvOpen } from './app-remote'
import { type ShelfScreen } from './app-screens'
import { sessionAccess } from './app-shelves'
import { PLAYBACK_OFF, shelfPlay } from './app-viewing'
import { phoneAction, type Episode } from './client'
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
import { ActionCell, TitleHeader, TitleSections } from './title-sections'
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
    library,
    playback,
    playbackTerms,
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
    (content, open) => <ActionCell open={open}>{content}</ActionCell>,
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
  const onTv =
    !device.television && plays
      ? (episode?: Episode, row?: boolean) => (
          <WatchOnTv
            film={film}
            episode={episode}
            row={row}
            // Her Termos de reprodução (#2611) are asked here, before the
            // TV plays as her.
            before={(play) =>
              playbackTerms.ask(household, [screen.chooser.person], play)
            }
          />
        )
      : undefined
  return (
    <>
      {!device.television && (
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
      )}
      <TitleSections
        title={film.title}
        group={viewers.length > 1}
        downloads={
          film.kind !== 'show' &&
          plays && (
            <>
              <ActionCell>
                <DownloadAction
                  client={client}
                  mode="single"
                  title={device.television ? 'Baixar nesta TV' : 'Baixar'}
                  description={film.title + ' · ' + viewers[0].name}
                  key={film.id}
                  save={({ quality, cellular }) =>
                    afterDownload(
                      () =>
                        client.download(
                          {
                            quality,
                            household,
                            id: film.id,
                            title: film.title,
                          },
                          viewers,
                          cellular,
                        ),
                      () => library(viewers[0].person, viewers[0].name),
                    )
                  }
                />
              </ActionCell>
              {device.television && sendToPhone(film.id)}
            </>
          )
        }
        registration={
          film.kind !== 'show' && (
            <Ratings
              key={[film.id, ...attendees].join('/')}
              viewers={viewers}
              frame={(content, open) => (
                <ActionCell open={open}>{content}</ActionCell>
              )}
              save={(ratings) =>
                client
                  .watched(film.id, attendees, ratings, film.title)
                  .finally(() => setViewingRevision((r) => r + 1))
              }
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
        {(page, actions, tabs) => {
          const header = (play?: ReactNode) => (
            <>
              <TitleHeader
                film={film}
                card={withProgress(film, shelf.unfinished ?? [])}
                page={page}
                posterWidth={posterWidth}
                television={device.television}
                play={play}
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
          // A series offers it once, over its episodes: the file or the
          // link is hers and is tied to no Episode.
          const supplied = !device.television && plays && (
            <SuppliedChoice key={film.id} />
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
                      {supplied}
                      {choices}
                    </>
                  )}
                  actions={
                    <>
                      {actions}
                      {tabs}
                    </>
                  }
                  initialAttendees={attendees}
                  onTv={onTv}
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
                      <View className="flex-row flex-wrap items-center gap-2">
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
                        {onTv?.()}
                      </View>
                    ),
                  )}
                  {actions}
                  {supplied}
                  {!device.television && film.synopsis && (
                    <Text numberOfLines={6} className="text-body-l text-fg">
                      {film.synopsis}
                    </Text>
                  )}
                  {choices}
                  {tabs}
                </>
              )}
              {resume && cardInfo(resume).continuing && (
                <Choice
                  quiet
                  onPress={() => {
                    request('remover', {
                      person: chooser.person,
                      film: film.id,
                    }).then(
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
                  }}
                >
                  <Text className={label}>Remover de Continuar assistindo</Text>
                </Choice>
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

/** Assistir na TV (#3037), while a TV that remembers this phone is open. */
function WatchOnTv({
  film,
  episode,
  row = false,
  before,
}: {
  film: Film
  episode?: Episode
  row?: boolean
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
      code={row ? episode?.code : undefined}
      play={() => before(() => playOnTv(title, name))}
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
