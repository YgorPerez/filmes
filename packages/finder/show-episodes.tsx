// A series' episodes on its page.
import { type ReactNode, useEffect, useState } from 'react'
import { type EpisodesLine, StartOver } from './tv-title-list'
import { Text, View } from 'react-native'
import { PartNotOpened } from './not-opened'
import { toast } from './toast'
import { reportFailure } from './failure-report'
import { listRead } from './app-openings'
import { Choice, label, PinPrompt, primaryLabel } from './access'
import { device, network, pages, client, liveAccount } from './app-device'
import { type Episode, type Season, type Profile } from './client'
import type { EpisodeRange } from './episode-ranges'
import { confirmEpisodes, episodeCounts, MARK_WORDS } from './episode-marks'
import type { EpisodeExtras } from './episode-menu'
import { savedOn, pageKey } from './page-cache'
import { personalClient } from './personal'
import { SeasonSelector } from './phone-episodes'
import { PartSelector } from './part-selector'
import type { Part } from './show-parts'
import { actionFailed } from './app-failure-report'
import { isOnline } from './connection'
import { PhonePlay, TvPlay } from './play-action'
import { ask } from './question'
import {
  firstCard,
  SeasonRowView,
  SeasonSheet,
  useKeptSeason,
  type EpisodesPart,
} from './season-part'
import { useShowProgress } from './show-progress'
import { theme } from './theme'
import { cardInfo, type CardProgress } from './title-card'
import {
  showAction,
  seasonFor,
  chooseEpisode,
  caughtUpLabel,
  withSeason,
  type ShowProgressView,
} from './title-page'
import {
  seasonLines,
  seasonPlace,
  seasonRows,
  type EpisodeRow,
} from './title-rows'
import { episodesFocus, type EpisodesStep } from './tv-focus'
import { Skeleton } from './ui/skeleton'

const NO_ROWS: EpisodesPart = { rows: [], draw: () => null }

/** `said` in the season's place. */
const noticeRow = (said: ReactNode): EpisodesPart => ({
  rows: [{ kind: 'notice', key: 'notice' }],
  draw: () => said,
})

async function revealEpisode(attendees: string[], show: string, item: Episode) {
  try {
    const rows = await client.seasons(
      attendees,
      show,
      item.season,
      item.episode,
    )
    const opened = rows
      .flatMap((row) => row.episodes)
      .find((e) => e.episode === item.episode && !e.hidden)
    if (!opened) reportFailure({ operation: 'page', code: 'missing_episode' })
    return opened
  } catch (error) {
    reportFailure({ operation: 'page', error })
    return undefined
  }
}

type ShowProps = {
  anime?: boolean
  saved: () => void
  lookupCode?: string
  /** The season its card stood for (#4087). */
  newSeason?: number
  chooser: Pick<Profile, 'person' | 'name'>
  viewerProgress?: ShowProgressView
  /** The page around it: its top, with the series' play action (`play`) and
   * what stands under it, and the rows of Episódios. */
  layout: (parts: {
    play?: ReactNode
    under?: ReactNode
    /** The TV's line that opens Episódios, at hers (#3964). */
    line?: EpisodesLine
    episodes: EpisodesPart
  }) => ReactNode
  /** Opens Episódios. */
  open: () => void
  show: string
  title: string
  seriesImage?: string | null
  resume?: CardProgress & { episode?: Episode; position: number }
  /** Beside the season's button. */
  download: (season: Season) => ReactNode
  /** What the sheet of an episode that plays offers. */
  more: (
    attendees: string[],
  ) =>
    | ((episode: Episode, ...sheet: Parameters<EpisodeExtras>) => ReactNode)
    | undefined
  attendees: string[]
  setAttendees: (people: string[]) => void
  profiles: Profile[]
  play: (episode: Episode, attendees: string[], startOver?: boolean) => void
  /** Assistir na TV (#3037), on the phone. */
  onTv?: (episode: Episode) => ReactNode
  getReady: (episode: Episode, attendees: string[]) => ReactNode
}

export function ShowEpisodes(props: ShowProps) {
  // A change of audience discards all previous previews and in-flight reveals.
  return <GroupEpisodes key={JSON.stringify(props.attendees)} {...props} />
}

function GroupEpisodes({
  anime,
  saved,
  lookupCode,
  newSeason,
  chooser,
  show,
  title,
  seriesImage,
  resume,
  download,
  more: extras,
  attendees,
  setAttendees,
  profiles,
  play,
  onTv,
  getReady,
  viewerProgress,
  layout,
  open,
}: ShowProps) {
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
    saved,
  )
  const [parts, setParts] = useState<Part[]>([])
  useEffect(() => {
    if (!anime) return
    let active = true
    const key = pageKey('titulo', {
      person: chooser.person,
      film: show,
      part: 'parts',
    })
    const read = () =>
      void client.showParts(chooser.person, show).then(
        (found) => {
          if (active) setParts(found)
        },
        (error) => {
          if (isOnline()) actionFailed('read_parts', error, [chooser.person])
        },
      )
    const stop = pages.listen((event) => {
      if (event.kind === 'fresh' && event.key === key) read()
    })
    read()
    return () => {
      active = false
      stop()
    }
  }, [anime, chooser.person, show])
  async function rate(part: Part, value: number | null) {
    try {
      setParts(
        await client.ratePart(chooser.person, show, part.episodes, value),
      )
      saved()
      return true
    } catch (error) {
      if (isOnline()) actionFailed('rate_part', error, [chooser.person])
      return false
    }
  }
  const { progress } = history
  const [known, setSeasons] = useState<Season[] | null>()
  const seasons = known && withSeason(known, newSeason)
  const [current, setCurrent] = useState<number | undefined>(() =>
    lookupCode ? Number(/^T(\d+)E/.exec(lookupCode)?.[1]) : newSeason,
  )
  const [savedAt, setSavedAt] = useState<string>()
  const person = attendees[0]
  const more = extras(attendees)
  const [locked, setLocked] = useState<Profile>()
  const [step, setStep] = useState<EpisodesStep>('opened')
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
          event.key !==
            pageKey('episodios', {
              person,
              show,
              ...(attendees.length > 1 && { attendees }),
            })
        )
          return
        if (event.kind === 'saved' && device.television)
          setSavedAt(event.savedAt)
        if (event.kind === 'current' || event.kind === 'fresh')
          setSavedAt(undefined)
        if (event.kind === 'fresh')
          void client.seasons(attendees, show).then(setSeasons, () => undefined)
      }),
    [person, attendees, show],
  )
  useEffect(() => {
    let active = true
    if (known !== undefined) return
    const asked = client.seasons(attendees, show)
    const leave = listRead(asked)
    void asked.then(
      (rows) => {
        if (active) setSeasons(rows)
      },
      () => {
        if (active) setSeasons(null)
      },
    )
    return () => {
      active = false
      leave()
    }
  }, [attendees, show, known])
  const selectedSeason = seasonFor(seasons ?? [], current, {
    interrupted,
    next: viewer?.next,
  })
  // An empty one has no details to ask for.
  const seasonNumber = selectedSeason?.episodes.length
    ? selectedSeason.number
    : undefined
  const { target, ...places } = seasonPlace(selectedSeason?.episodes ?? [], {
    lookupCode,
    interrupted,
    viewer,
  })
  const kept = useKeptSeason(selectedSeason, places, { lookupCode, title })
  const [details, setDetails] = useState<ReadonlyMap<string, Episode>>()
  useEffect(() => {
    if (seasonNumber === undefined) return
    const controller = new AbortController()
    void client.seasons(attendees, show, seasonNumber).then(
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
  }, [attendees, show, seasonNumber])
  const [revealed, setRevealed] = useState<ReadonlyMap<string, Episode>>()
  async function reveal(item: Episode) {
    const opened = await revealEpisode(attendees, show, item)
    if (opened)
      setRevealed((before) => new Map(before).set(item.episode, opened))
    else toast('Não foi possível mostrar os detalhes. Tente novamente.')
  }
  const choose = () => {
    open()
    // It may be in another range than the one open.
    kept.reach(target?.episode)
    setStep('episode')
  }
  const select = (number: number) => {
    setStep('season')
    setCurrent(number)
    kept.choseSeason()
  }
  const column = {
    lines: seasonLines(seasons),
    open: selectedSeason?.number ?? 0,
    choose: select,
  }
  if (seasons === undefined)
    return layout({
      play: <Skeleton className="h-11 min-w-48" />,
      line: { press: choose },
      episodes: { ...NO_ROWS, seasons: column },
    })
  if (seasons === null)
    return layout({
      line: { press: choose, preferred: true },
      episodes: {
        ...noticeRow(
          <PartNotOpened again={() => setSeasons(undefined)}>
            Os episódios não abriram.
          </PartNotOpened>,
        ),
        seasons: column,
      },
    })
  if (!selectedSeason)
    return layout({
      line: { press: choose, preferred: true },
      episodes: {
        ...noticeRow(
          <Text className={label}>Sem episódios numerados no Catálogo.</Text>,
        ),
        seasons: column,
      },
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
      episodes: NO_ROWS,
    })
  const chosen = selectedSeason
  const focus = episodesFocus(step, !!primary)
  const said = history.busy ? (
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
        {seasons.reduce((sum, row) => sum + row.episodes.length, 0)} vistos
        {progress.next ? ' · Próximo: ' + progress.next : ''}
      </Text>
    )
  )
  const rows = seasonRows(kept, {
    seasons: seasons.length,
    progress: !!said,
    next: seasons[seasons.indexOf(chosen) + 1]?.number,
    details: revealed ? new Map([...(details ?? []), ...revealed]) : details,
    viewer,
    watched: new Set((progress ?? viewer)?.watched),
    resume: resume && {
      episode: interrupted,
      position: resume.position,
      percent: cardInfo(resume).percent,
    },
    target,
    counts: episodeCounts(seasons, new Set(progress?.watched)),
    markOf: history.markOf,
    empty: chosen.episodes.length ? undefined : chosen.number,
  })
  const landing = focus.episode
    ? target?.episode
    : focus.first
      ? firstCard(rows)
      : undefined
  /** Vi até aqui on a row, what takes it back, or how it goes. */
  function historyOf({ listed, mark: state, count }: EpisodeRow) {
    if (!state) return undefined
    const change = () => {
      setCurrent(listed.season)
      void history.change(listed.episode)
    }
    const press = {
      mark: () => {
        if (count <= 1) change()
        else
          ask({
            title: MARK_WORDS.mark,
            text: confirmEpisodes(chooser.name, count),
            answers: [{ text: 'Confirmar', onPress: change }],
          })
      },
      undo: change,
      saving: () => undefined,
      retry: history.retry,
      refresh: history.retry,
    }
    return { state, name: chooser.name, press: press[state] }
  }
  const selector = {
    parts: parts.length > 0 && (
      <PartSelector
        parts={parts}
        seasons={seasons.length}
        television={device.television}
        watched={new Set(viewer?.watched)}
        name={chooser.name}
        markOf={history.markOfPart}
        change={(key, episodes) => void history.change(key, episodes)}
        retry={history.retry}
        rate={rate}
        go={(part) => {
          const season = seasons.find((s) => s.number === part.from.season)
          if (!season) return
          setCurrent(season.number)
          kept.choosePart(season, part.episodes[0]!)
          setStep('range')
        }}
      />
    ),
    seasons,
    chosen,
    select,
    ranges: kept.whole.ranges,
    first: kept.window.first,
    selectRange: (range: EpisodeRange) => {
      setStep('range')
      kept.chooseRange(range)
    },
    reading: kept.reading,
  }
  return layout({
    line: {
      press: choose,
      preferred: focus.choose,
      detail: caughtUp ? caughtUpLabel : undefined,
    },
    play: device.television ? (
      primary && (
        <>
          {getReady(primary.item, attendees)}
          <TvPlay
            preferred={focus.play}
            press={() => play(primary.item, attendees)}
          >
            {primary.label}
          </TvPlay>
          {primary.stopped && (
            <StartOver press={() => play(primary.item, attendees, true)} />
          )}
        </>
      )
    ) : (
      <>
        {primary && getReady(primary.item, attendees)}
        <View className="flex-row flex-wrap items-center gap-2">
          {primary && (
            <PhonePlay
              action={primary}
              preferred={focus.play}
              play={() => play(primary.item, attendees)}
              restart={() => play(primary.item, attendees, true)}
            />
          )}
          {primary && onTv?.(primary.item)}
          {caughtUp && <Text className={label}>{caughtUpLabel}</Text>}
          <Choice primary={!primary} preferred={focus.choose} onPress={choose}>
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
        {profiles.length > 1 && (
          <>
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
        )}
      </>
    ),
    episodes: {
      rows,
      seasons: column,
      going: kept.going(rows, target),
      landing,
      long: kept.whole.ranges.length
        ? { reading: kept.reading, bar: <SeasonSelector {...selector} /> }
        : undefined,
      draw: (row) => (
        <SeasonRowView
          row={row}
          reveal={reveal}
          kept={kept}
          history={historyOf}
          more={more}
          progress={said}
          controls={
            <SeasonSelector
              {...selector}
              download={chosen.episodes.length > 0 && download(chosen)}
            />
          }
          play={(item) => play(item, attendees)}
          onward={(to) => {
            setStep('range')
            if ('season' in to) setCurrent(to.season)
            kept.wentOn('range' in to ? to.range : undefined)
          }}
          seriesImage={seriesImage}
          landing={landing}
          landed={() => setStep('landed')}
        />
      ),
      over: (
        <SeasonSheet rows={rows} kept={kept} history={historyOf} more={more} />
      ),
    },
  })
}
