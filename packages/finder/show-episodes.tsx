// A series' episodes on its page.
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, PinPrompt, primaryLabel } from './access'
import { device, network, pages, client, liveAccount } from './app-device'
import { type Episode, type Season, type Profile } from './client'
import { confirmEpisodes, episodeCounts } from './episode-marks'
import { type ViewNode } from './native-refs'
import { savedOn, pageKey } from './page-cache'
import { personalClient } from './personal'
import { PhoneEpisode, SeasonCards, SeasonSelector } from './phone-episodes'
import { PlayLabel } from './play-action'
import { ask } from './question'
import { EpisodePicker } from './screens'
import { useShowProgress } from './show-progress'
import { theme } from './theme'
import { cardInfo, type CardProgress } from './title-card'
import {
  showAction,
  seasonFor,
  seasonStart,
  chooseEpisode,
  caughtUpLabel,
  type ShowProgressView,
} from './title-page'
import { episodesFocus, type EpisodesStep } from './tv-focus'
import { Skeleton } from './ui/skeleton'

export function ShowEpisodes({
  lookupCode,
  reveal,
  chooser,
  show,
  seriesImage,
  resume,
  download,
  paired,
  initialAttendees,
  profiles,
  play,
  getReady,
  viewerProgress,
  layout,
  open,
}: {
  lookupCode?: string
  reveal: (target: ViewNode) => void
  chooser: Pick<Profile, 'person' | 'name'>
  viewerProgress?: ShowProgressView
  /** The page around it: its top, with the series' play action (`play`) and
   * what stands under it, and Episódios. */
  layout: (parts: {
    play?: ReactNode
    under?: ReactNode
    episodes: ReactNode
  }) => ReactNode
  /** Opens Episódios. */
  open: () => void
  show: string
  seriesImage?: string | null
  resume?: CardProgress & { episode?: Episode; position: number }
  paired?: (season: number, episodeId?: string) => ReactNode
  download: (target: Season | Episode) => ReactNode
  initialAttendees: string[]
  profiles: Profile[]
  play: (episode: Episode, attendees: string[]) => void
  getReady: (episode: Episode, attendees: string[]) => ReactNode
}) {
  const [pairedClient] = useState(() =>
    personalClient(async (_, input) =>
      network('acao', {
        ...(input.body as Record<string, unknown> | undefined),
        acao: input.path,
        person: chooser.person,
        film: show,
      }),
    ),
  )
  const history = useShowProgress(
    show,
    chooser.person,
    chooser.name,
    device.television ? undefined : liveAccount,
    pairedClient,
  )
  const [menu, setMenu] = useState<string>()
  const { progress } = history
  const [seasons, setSeasons] = useState<Season[] | null>()
  const [current, setCurrent] = useState<number | undefined>(() =>
    lookupCode ? Number(/^T(\d+)E/.exec(lookupCode)?.[1]) : undefined,
  )
  const [savedAt, setSavedAt] = useState<string>()
  const person = initialAttendees[0]
  const [tvAttendees, setAttendees] = useState(initialAttendees)
  const attendees = device.television ? tvAttendees : initialAttendees
  const [locked, setLocked] = useState<Profile>()
  const [step, setStep] = useState<EpisodesStep>('opened')
  // Android scrolls to a new focus target only after the rows have a layout.
  const targetRef = useRef<ViewNode>(null)
  const viewer = progress?.person === chooser.person ? progress : viewerProgress
  const interrupted = resume?.position ? resume.episode?.episode : undefined
  const { play: primary, caughtUp } = showAction(
    seasons?.flatMap((s) => s.episodes.filter((e) => e.playable)) ?? [],
    attendees.includes(chooser.person) ? viewer : undefined,
    attendees.includes(chooser.person) ? interrupted : undefined,
  )
  // Heard while the page is open: the server answers after the kept rows show.
  useEffect(
    () =>
      pages.listen((event) => {
        if (
          !('key' in event) ||
          event.key !== pageKey('episodios', { person, show })
        )
          return
        if (event.kind === 'saved' && device.television)
          setSavedAt(event.savedAt)
        if (event.kind === 'current' || event.kind === 'fresh')
          setSavedAt(undefined)
        if (event.kind === 'fresh')
          void client.seasons(person, show).then(setSeasons, () => undefined)
      }),
    [person, show],
  )
  useEffect(() => {
    let active = true
    if (seasons !== undefined) return
    void client.seasons(person, show).then(
      (rows) => {
        if (active) setSeasons(rows)
      },
      () => {
        if (active) setSeasons(null)
      },
    )
    return () => {
      active = false
    }
  }, [person, show, seasons])
  const selectedSeason = seasonFor(seasons ?? [], current, {
    interrupted,
    next: viewer?.next,
  })
  const seasonNumber = selectedSeason?.number
  const [details, setDetails] = useState<ReadonlyMap<string, Episode>>()
  useEffect(() => {
    if (seasonNumber === undefined) return
    const controller = new AbortController()
    void client.seasons(person, show, seasonNumber).then(
      (rows) => {
        const season = rows.find((row) => row.number === seasonNumber)
        if (!controller.signal.aborted && season)
          setDetails(
            new Map(season.episodes.map((item) => [item.episode, item])),
          )
      },
      () => {
        /* The catalog rows stay playable without TMDB. */
      },
    )
    return () => {
      controller.abort()
    }
  }, [person, show, seasonNumber])
  if (seasons === undefined)
    return layout({
      play: <Skeleton className="h-11 min-w-48" />,
      episodes: null,
    })
  if (seasons === null)
    return layout({
      episodes: (
        <Choice
          onPress={() => {
            setSeasons(undefined)
          }}
        >
          <Text className={label}>Tentar buscar episódios novamente</Text>
        </Choice>
      ),
    })
  if (!selectedSeason)
    return layout({
      episodes: (
        <Text className={label}>Sem episódios numerados no Catálogo.</Text>
      ),
    })
  if (locked)
    return layout({
      under: (
        <PinPrompt
          profile={locked}
          television={device.television}
          unlock={client.unlock}
          cancel={() => setLocked(undefined)}
          done={() => {
            setAttendees([...attendees, locked.person])
            setLocked(undefined)
          }}
        />
      ),
      episodes: null,
    })
  const counts = episodeCounts(seasons, new Set(progress?.watched))
  const chosen = selectedSeason
  const target =
    chosen.episodes.find((e) => e.code === lookupCode) ??
    chosen.episodes.find((e) => e.episode === interrupted) ??
    chosen.episodes.find((e) => e.code === viewer?.next) ??
    chosen.episodes[0]
  // A code she looked for is in sight, wherever she is in the show.
  const found = chosen.episodes.findIndex((e) => e.code === lookupCode)
  const start = viewer
    ? Math.min(
        seasonStart(chosen.episodes, { interrupted, next: viewer.next }),
        found < 0 ? chosen.episodes.length : found,
      )
    : undefined
  const focus = episodesFocus(step, !!primary)
  return layout({
    play: (
      <>
        {primary && getReady(primary.item, attendees)}
        <View className="flex-row flex-wrap items-center gap-2">
          {primary && (
            <Choice
              primary
              preferred={focus.play}
              onPress={() => play(primary.item, attendees)}
            >
              <PlayLabel>{primary.label}</PlayLabel>
            </Choice>
          )}
          {caughtUp && <Text className={label}>{caughtUpLabel}</Text>}
          <Choice
            primary={!primary}
            preferred={focus.choose}
            onPress={() => {
              open()
              setStep('episode')
              // Once Episódios, which may have been closed, has a layout.
              requestAnimationFrame(() => {
                if (targetRef.current) reveal(targetRef.current)
              })
            }}
          >
            <Text className={primary ? label : primaryLabel}>
              {chooseEpisode}
            </Text>
          </Choice>
        </View>
      </>
    ),
    under: device.television && (
      <>
        {savedAt && (
          <Text className={label}>Episódios salvos em {savedOn(savedAt)}</Text>
        )}
        <Text className={label}>Quem está assistindo?</Text>
        <View className="flex-row flex-wrap gap-2">
          {profiles.map((profile) => {
            const selected = attendees.includes(profile.person)
            const name = (
              <Text
                className={label}
                style={{
                  color: selected ? theme.color.brandInk : theme.color.fg,
                }}
              >
                {selected ? '✓ ' : ''}
                {profile.name}
              </Text>
            )
            return profile.person === person ? (
              <View key={person} className="p-[13px]">
                {name}
              </View>
            ) : (
              <Choice
                key={profile.person}
                selected={selected}
                onPress={() =>
                  !selected && profile.locked
                    ? setLocked(profile)
                    : setAttendees(
                        selected
                          ? attendees.filter((id) => id !== profile.person)
                          : [...attendees, profile.person],
                      )
                }
              >
                {name}
              </Choice>
            )
          })}
        </View>
      </>
    ),
    episodes: (
      <View className="gap-4">
        {history.busy ? (
          <Text accessibilityLiveRegion="polite" className={label}>
            Salvando…
          </Text>
        ) : history.failed ? (
          <Choice quiet onPress={history.retry}>
            <Text className={label}>
              {history.failed === 'refresh'
                ? 'Falha ao atualizar o progresso. Atualizar novamente'
                : 'Não foi possível confirmar a gravação. Tentar salvar de novo'}
            </Text>
          </Choice>
        ) : (
          progress && (
            <Text accessibilityLiveRegion="polite" className={label}>
              {progress.name} · {progress.watched.length} de{' '}
              {seasons.reduce((sum, row) => sum + row.episodes.length, 0)}{' '}
              vistos
              {progress.next ? ' · Próximo: ' + progress.next : ''}
            </Text>
          )
        )}
        <EpisodePicker
          seasons={[chosen]}
          resume={interrupted}
          season={(_, rows) => (
            <View className="gap-group">
              <SeasonSelector
                seasons={seasons}
                chosen={chosen}
                select={(number) => {
                  setStep('season')
                  setCurrent(number)
                }}
                download={
                  <>
                    {paired?.(chosen.number)}
                    {download(chosen)}
                  </>
                }
              />
              <SeasonCards key={chosen.number} start={start}>
                {rows}
              </SeasonCards>
            </View>
          )}
          row={(item, resumed) => {
            const watched = (progress ?? viewer)?.watched.includes(item.episode)
            const undo = history.undo === item.episode
            const next = viewer ? viewer.next === item.code : resumed
            const count = counts.get(item.episode) ?? 0
            const marks =
              progress && !history.busy && !history.failed && (undo || !watched)
            const folded = !undo && !next && menu !== item.episode
            const more = marks && folded && (
              <Choice
                quiet
                compact
                accessibilityLabel={'Mais sobre ' + item.code}
                onPress={() => setMenu(item.episode)}
              >
                <Text className={label}>•••</Text>
              </Choice>
            )
            const mark = marks && !folded && (
              <Choice
                quiet
                compact
                accessibilityLabel={
                  (undo ? 'Desfazer marcação até ' : 'Vi até aqui, ') +
                  item.code +
                  ', ' +
                  progress.name
                }
                onPress={() => {
                  setCurrent(item.season)
                  const change = () => {
                    setMenu(undefined)
                    void history.change(item.episode)
                  }
                  if (undo || count <= 1) change()
                  else
                    ask({
                      title: 'Vi até aqui',
                      text: confirmEpisodes(progress.name, count),
                      answers: [{ text: 'Confirmar', onPress: change }],
                    })
                }}
              >
                <Text className={label}>
                  {undo ? 'Desfazer' : 'Vi até aqui'}
                </Text>
              </Choice>
            )
            return (
              <PhoneEpisode
                key={item.episode}
                targetRef={item === target ? targetRef : undefined}
                preferred={focus.episode && item === target}
                item={details?.get(item.episode) ?? item}
                seriesImage={seriesImage}
                watched={watched}
                percent={resumed && resume ? cardInfo(resume).percent : 0}
                next={next}
                mark={mark}
                menu={more}
                position={resumed ? resume?.position : undefined}
                play={() => play(item, attendees)}
                download={
                  <>
                    {paired?.(item.season, item.episode)}
                    {download(item)}
                  </>
                }
              />
            )
          }}
        />
      </View>
    ),
  })
}
