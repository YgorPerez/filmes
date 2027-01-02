import { installationOf } from './server-env'
import {
  accessChanged,
  keyRequested,
  newcomerAdded,
} from '../../server/access-changes'
import { viewingGrants } from '../../server/viewing-grants'
import { CODE_LIFETIME, tvCodes, type Reserved } from '../../server/tv-codes'
import { attemptLimit, type AttemptLimit } from './attempt-limit'
import {
  backTo,
  browserOf,
  type GroupFace,
  browserSessions,
  HOUSEHOLD_COOKIE as cookie,
  makeRoom,
  newOpening,
  openingCookie,
  openPages,
  provenHere,
  tvBack,
  type CasaPages,
} from './shared-browsers'
import { downloadExchange } from './paired-download'
import { changeEpisodes, episodeKey } from './episode-marks'
import { rankedRecovery } from '../../server/ranked-recovery'
import {
  NAMED_FAILURES,
  resolverOrigin,
} from '@filmes/finder/playback-recovery'
import {
  preferFile,
  preferLastFile,
  playbackFile,
  remainingFiles,
  untried,
} from '../../server/playback-file'
import { readShowProgressView } from './title-page'
import {
  downloadId,
  type DebridClient,
  type DebridFailureKind,
} from '../../server/debrid-client'
import { debridClient, keySaved } from '../../server/debrid-clients'
import {
  compatibleTorrent,
  directOrPeerFile,
  refreshAddon,
  resolveAddon,
  type SourceOptions,
  torrentSources,
  type Preparation,
} from '../../server/debrid-playback'
import { lastHeightFirst } from '../../server/last-height'
import { takeUses } from '../../server/debrid-files'
import { learnBeside } from '../../server/learn-tracks'
import { keptPlace } from '../../server/side-search'
import { directLink } from '../../server/direct-link'
import { isDirect, playbackAccount } from '../../server/direct-http'
import { linkAudio } from '../../server/direct-tracks'
import { audioOf, knownAudio } from '../../server/heard-audio'
import {
  acceptedAudio,
  inspectsShared,
  originalOnly,
  throughAccepted,
  withCastDiagnosis,
} from '../../server/accepted-audio'
import { originalOrder, originalOrderOf } from '../../server/original-order'
import { mayOpen, withRecordings } from '../../server/cinema-recording'
import {
  listsOf,
  listTime,
  passedOver,
  type ListTime,
} from '../../server/list-time'
import {
  deviceVideoViewer,
  householdViewer,
  issueVideo,
  personViewer,
} from '../../server/video-proxy'
import {
  playGoesOn,
  playStarts,
  watchedAccount,
} from '../../server/real-debrid-proxy'
import { AnswerError, outsideFailed } from '../../server/outside-failure'
import {
  checkFailedFile,
  converterFailedFile,
  failedDownload,
  openedForPage,
} from '../../server/converter-files'
import {
  converterDiagnosis,
  converterEnded,
  converterIsDown,
  converterKnownDown,
} from '../../server/converter-state'
import { failedLately, keyOrder, throughKeys } from '../../server/key-rests'
import { asPlay } from '../../server/play-first'
import type { Waiter } from '../../server/preparation'
import { checkLimits, checkTracks } from '../../server/track-check'
import type { Media, Stream } from '../../server/addons/stremio'
import { episodeMapping } from '../../server/episode-mapping'
import { isUsenet } from '../../server/source-kind'
import {
  allowsPersonalSources,
  browserOpens,
  capabilitiesOf,
  groupOf,
  carriedSize,
  observedOf,
  playsAsItIs,
  usesConverter,
} from '../../server/sources'
import { processSignaling } from '../../server/signaling'
import { deliveryHistory } from '../../server/delivery-history'
import { playbackHistory, recordOutcome } from './playback-history'
import { keepStart, MOST_BYTES } from '../../server/playback-starts'
import { checkCounter, countOpen } from './platform-opens'
import { playbackContextOf } from '../../server/playback-aggregates'
import { timed, timeResolver } from '../../server/playback-stages'
import { resumeCount, type ResumeCount } from '../../server/resume-counts'
import { type NotAired, notAired } from '@filmes/finder/not-aired'
import { playerEpisodes } from '@filmes/finder/player-options'
import {
  languageBase,
  type SourceDetail,
  type TorrentReason,
} from '@filmes/finder/source-details'
import {
  administration,
  sharedAccess,
  type SharedAccess,
} from '../../server/administration'
import {
  embeddedSubtitle,
  keepReading,
  liveAlignment,
  withLocalReading,
} from '../../server/subtitles/local'
import {
  anotherSubtitle,
  isForAnother,
} from '../../server/subtitles/another-subtitle'
import { keepConfirmed } from '../../server/subtitles/confirmed-times'
import {
  isByOpenedFile,
  isByReference,
  openedAlignment,
  referenceAlignment,
} from '../../server/subtitles/file-reference'
import { subtitleProviders } from '../../server/subtitles/sources'
import { openSubtitlesStatus } from '../../server/subtitles/opensubtitles-com'
import { debridStatus } from '../../server/debrid-account'
import type { ServiceStatuses } from '@filmes/finder/administration'
import {
  householdTechnicalPath,
  type HouseholdHome,
  type HouseholdMember,
  type HouseholdService,
  type TechnicalState,
} from '@filmes/finder/household-page'
import {
  checkService,
  forgetServiceStatus,
  serviceStatuses,
  SYSTEM_CLOCK,
  type Service,
  type ServiceCheck,
  type ServiceClock,
} from './household-services'
import {
  forgetHouseholdSubtitles,
  inlineSubtitles,
  selectedOffers,
  moreLanguages,
  type ForHousehold,
  type SubtitleQuery,
} from '../../server/subtitles'
import {
  inlineToken,
  streamSubtitles,
  type InlineReader,
} from '../../server/subtitles/inline'
import { deeplStatus, deeplTarget } from '../../server/subtitles/deepl'
import { keptServed, subtitleAnswer } from '../../server/subtitles/sync'
import { openedEnds, rememberOpened } from '../../server/subtitles/opened-files'
import { subtitlesWithTranslation } from '../../server/subtitles/translate'
import { aniSkipTimes, hasAniSkip } from '../../server/aniskip'
import { episodeMarkers, type EpisodeMarkers } from '../../server/introdb'
import {
  audioMarkers,
  decodePoints,
  audioFileKey,
  recordFingerprint,
} from '../../server/fingerprints'
import { MY_PROFILE_PATH } from '@filmes/finder/settings'
import { viewerFilters } from '@filmes/finder/filter-fields'
import { withinOf, type Within } from '@filmes/finder/similar-list'
import { discoverySearch } from '@filmes/finder/filter-query'
import { namedOptions } from '@filmes/finder/option-names'
import { discoveryGroups } from '@filmes/finder/filter-groups'
import { exploreChrome } from '@filmes/finder/explore-chrome'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import {
  groupAnime,
  groupKind,
  kindSides,
  singleKind,
} from '@filmes/finder/kind-choices'
import { shortDate } from '@filmes/finder/dates'
import { placeOf, releaseSections } from '@filmes/finder/release-list'
import { releaseTitleKind } from '@filmes/engine/title-word'
import { releaseCalendar, releaseList } from './open-releases'
import { releasesSearch, tmdbTitleUrl } from '#/content/paths'
import {
  type GallerySearch,
  badgeOf,
  browseRequestOf,
} from '#/content/gallery-search'
import { createHash, randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { renderSVG } from 'uqr'
import type {
  TvCommand,
  TvConfirmCommand,
  HouseholdCollectionCommand,
  HouseholdDefaultsCommand,
  HouseholdCreateCommand,
  HouseholdActionCommand,
} from '#/content/lists'
import {
  type Result,
  authorize,
  actingIdentity,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
import {
  playableHere,
  requestAccount,
  readCookie,
  serverEnv,
  tokenHash,
  withServerMs,
} from './server-env'
import { ownSignInOf } from './profile-session'
import {
  AUDIO_LANGUAGES,
  setHouseholdLogin,
  unlockProfile,
  setProfilePin,
  signInHousehold,
  pairSignedIn,
  signOutDevice,
  removeUncollectedDevice,
  forgetRemote,
  isBrowserRemote,
  rememberRemote,
  tvRemotes,
  sharedProfiles,
  sharedShelves,
  type HouseholdAccess,
  type BrowserAccess,
  restoreGroup,
  addToCollection,
  householdCollection,
  removeFromCollection,
  filmCovers,
  readHouseholdList,
  type CollectionJson,
  type HouseholdList,
  filmPage,
  type Engine,
  type Outcome,
  panelSliders,
  readMoods,
  type PanelSlider,
  setHouseholdDefaults,
  addHouseholdMember,
  createHousehold,
  formerEpisodes,
  currentEpisode,
  deleteHousehold,
  householdHistory,
  householdTvs,
  pairedDevices,
  groupMembers,
  type TvDevice,
  type TvViewer,
  disconnectUnused,
  openDevice,
  isTvPage,
  pairTv,
  prepareTvHome,
  remakeTvHomes,
  proveTvKind,
  provenTvKinds,
  type TestedTvKind,
  revokeTv,
  nameDevice,
  tvProfiles,
  tvProfileTitle,
  tvPosition,
  dismissPlayback,
  audioProfile,
  audioProfileSet,
  subtitleAppearanceSet,
  sharedProgress,
  tvSync,
  playbackCredential,
  playsThroughDebrid,
  householdPlatformKey,
  platformKeyRequest,
  requestPlatformKey,
  type PlatformKeyRequest,
  playCredential,
  acceptPlaybackTerms,
  setFailureReportChoice,
  failureReportChoice,
  playbackGate,
  castTitles,
  filmTileMeta,
  nameEpisodes,
  outsideOfEpisode,
  unlistedSeasons,
  showEpisodes,
  unambiguousEpisodes,
  markEpisodes,
  requestToday,
  tvSession,
  groupRecommendation,
  prepareGroupRecommendation,
  searchFilterItems,
  searchCatalog,
  titlesOverLimit,
  searchKey,
  tvSearch,
  tvEpisodes,
  tvTitles,
  tvWatchedEpisode,
  tvShelves,
  tvTonight,
  tvWatched,
  listHouseholds,
  readHousehold,
  readHouseholdDebrid,
  householdDeeplKey,
  readHouseholdDeepl,
  readHouseholdAccess,
  type HouseholdAccessStatus,
  setHouseholdDeepl,
  removeHouseholdDeepl,
  type HouseholdDeeplStatus,
  removeHouseholdDebrid,
  readHouseholdOpenSubtitles,
  setHouseholdOpenSubtitles,
  removeHouseholdOpenSubtitles,
  openSubtitlesLoginOf,
  type HouseholdOpenSubtitlesStatus,
  readPeople,
  readVisiblePeople,
  removeHouseholdMember,
  renameHousehold,
  setHouseholdServices,
  setHouseholdDebrid,
  orderHouseholdDebrid,
  streamingServices,
  type ErrorOutput,
  type ErrorReason,
  type HouseholdHistory,
  type HouseholdJson,
  type HouseholdDebridStatus,
  type Person,
  type StreamingService,
  type StreamingServicesJson,
  browseOptions,
  editSessionRequest,
  mergeReadFields,
  popularTags,
  readRequest,
  childMayPlay,
  playedLanguages,
  titleLength,
  forChildren,
  householdArrivals,
  type Release,
  sessionRequestEditDraft,
  type BrowseOptions,
  type Mood,
  type PopularTag,
  type ReadFields,
  type ListFilter,
  presenteName,
} from '@filmes/engine'
import {
  parseCollectionAction,
  type CollectionAction,
  type CollectionRefusal,
  isHouseholdDefaultsRefusal,
  type HouseholdDefaults,
  type HouseholdDefaultsRefusal,
  HOUSEHOLDS_PATH,
  householdPath,
  NEW_HOUSEHOLD_PATH,
  parseHouseholdAction,
  parseNewHousehold,
  type HouseholdAction,
  type HouseholdNotice,
  type HouseholdRefusal,
  type NewHouseholdForm,
} from '#/content/session-request'
import {
  parseRestrictions,
  deviceRequestFields,
  parseSessionRequest,
  type SessionRequestEditForm,
  type SessionRequestForm,
} from '#/content/request-form'
import { homeRows, type ShelfRow } from './shelf-context'
import {
  isHouseholdShareAction,
  type HouseholdShareAction,
} from '#/content/household-share'
import { waitSeconds } from '@filmes/finder/pin-wait'
import { OWNER_REQUIRED } from '#/content/required'
import { facetDiscovery, facetTags, type Watching } from './app-facet'
import { nameRead } from './app-name'
import { withinChild } from './child-profile'
import { childSearch } from './child-search'
import {
  appEngine,
  appLinkEngine,
  appSignedEngine,
  logEngineError,
} from './engine'
import { valueOrCode } from './engine-log'
import { importBody } from './finder-upload'
import { reply as response } from './app-reply'
import {
  castVideoViewer,
  isCastReceiver,
  serveCastReceiver,
  serveCastSender,
} from './cast'
import { castCasas } from './cast-casas'
import { isWebTv, serveWebTv, tvSubtitleBearer, webTvName } from './web-tv'
import { triedPin } from './pin-tries'
import { sessionResponse } from './session-response'
import { sessionTelling, tellsWhole } from './session-tell'
import { forProfile, TV_SOCIAL } from './finder-tv-social'
import { toWatchPage } from './to-watch'
import { continuations, handoffTarget, readPlace } from './finder-handoff'
import { appTaste } from './app-taste'
import { titleLine } from '@filmes/finder/title-card'
import { titleActions, type TitlePage } from '@filmes/finder/title-page'
import { titlePage } from './title-page'
import { peopleFromEngine, type Acting } from './people'
import { parseFilmAction } from '#/content/person-action'
import { runFilmAction } from './film-action'
import {
  isShowStateAction,
  SHOW_STATE_ACTIONS,
} from '@filmes/finder/show-state'
import { appTitleAction, askedOf, titleRead, writeSeen } from './app-title'
import { makeUnseenSends } from './unsee'
import { CASA_MARKS } from '#/content/person-action'
import { withMarks, withTitleCards } from './title-cards'
import { editBillboard } from './billboard-actions'
import { deviceCriteria, deviceSeeds } from './device-request'
import type { SessionPerson } from './session-item'
import { sessionPeople } from './session-people'
import {
  deviceSessionRead,
  deviceSessions,
  deviceHomeSessions,
  deviceRepeat,
  deviceVote,
  deviceVoteAsked,
} from './device-sessions'
import { playerFilm } from '#/content/player-details'
import {
  authFromEnvironment,
  confirmation,
  currentProfile,
  finderSigningKey,
  fromCasaBrowser,
  clientIpHash,
  clientNetworkHash,
  requestLimit,
  remoteStands,
  tvApprover,
  type Owner,
  type TvApprover,
} from './owners'
import {
  firstPageOptions,
  galleryPage,
  appGalleryCount,
  serviceChoices,
  tagMenu,
  tagsFound,
  type TagsAsked,
  type TagsOf,
  type OnlyOursChoice,
} from './people'
import { HISTORY } from '#/ui/household-settings'
import type { ListOptions } from '#/content/gallery-search'
import { object, strings } from './is-object'

// Editing an open Session's request and Restrições on the web (#372, map #369): the page is the form filled with the
// current version (`sessionRequestEditDraft`), and saving redoes the Session with every film on the screen kept where
// it still passes (`editSessionRequest`). Only a Dono among the Presentes edits, and a told Session has no edit. The
// form's route is `sessionEditAction`, in `sessions.ts`. Server only.

/** The Climas as chips: every one, and the ones "Nada de" can turn away. */
export const moodChoices = (moods: ReadonlyArray<Mood>) => ({
  moods: moods.map((m) => m.name),
  noMoods: moods.filter((m) => m.popularity === null).map((m) => m.name),
  /** The IMDb genres of each Clima that has some (#1424). */
  moodGenres: Object.fromEntries(
    moods
      .filter((m) => m.imdbGenres.length > 0)
      .map((m) => [m.name, [...m.imdbGenres]]),
  ) as Record<string, readonly string[]>,
})

/** The filter sheet's values (#989): the Galeria's, with the Climas Só de
 * and Nada de can name and the popular tags. */
export const listOptionsOf = (
  browse: BrowseOptions,
  moods: Pick<ReturnType<typeof moodChoices>, 'noMoods' | 'moodGenres'>,
  tags: readonly PopularTag[],
): ListOptions => ({
  genres: browse.genres,
  countries: browse.countries,
  languages: browse.languages,
  services: browse.services,
  awards: browse.awards,
  curatedLists: browse.curatedLists,
  moods: moods.noMoods,
  tags,
  moodGenres: moods.moodGenres,
})

/** What the edit page shows: the form's fields and the Climas to choose
 * from; or why there is no form. */
export type SessionEditPage =
  | {
      readonly id: string
      readonly fields: SessionRequestEditForm
      /** The list filters the Cartaz's acrescentar read, which `fields`
       * now hold (#1221): their words, and the fields they changed as the
       * request had them, for the save bar to count them as changed. */
      readonly filled?: {
        readonly words: readonly string[]
        readonly before: Pick<SessionRequestEditForm, 'filters' | 'onlyTags'>
      }
      /** The Presentes checked: the current ones, or a new Session's
       * (#548). */
      readonly attendees: readonly string[]
      /** Every Pessoa to choose from, the Dono looking first. */
      readonly people: readonly SessionPerson[]
      readonly moods: readonly string[]
      /** The Climas "Nada de" can turn away (#387). */
      readonly noMoods: readonly string[]
      /** Só o que temos: the Casa's services, or a pick (#500). */
      readonly ours: OnlyOursChoice
      /** The Painel and the tag picker, as in Nova Sessão (#933). */
      readonly sliders: readonly PanelSlider[]
      readonly popularTags: readonly PopularTag[]
      /** The filter sheet's values (#989); none when the engine did not
       * give them. */
      readonly lists?: ListOptions | null
      /** The list's kind, which a redo keeps: shown read-only (#933). */
      readonly kind: 'film' | 'show'
      /** Only the Anime of that kind (#3190), which a redo keeps too. */
      readonly anime?: boolean
    }
  | 'unknown'
  | 'closed'
  | 'absent'

/** What the edit needs from the engine. */
export interface SessionEdits {
  /** The current request and the Presentes of open Session `id`. */
  draft(id: string): Promise<
    Outcome<
      SessionRequestEditForm & {
        readonly attendees: readonly string[]
        readonly household?: string
        readonly kind?: 'show'
        readonly anime?: boolean
      }
    >
  >
  /** What Só o que temos offers on Session `id`, from its Casa
   * `household` as the Dono `viewer` sees it (#500). */
  ours(household: string | undefined, viewer: string): Promise<OnlyOursChoice>
  /** The Climas as chips, and the ones "Nada de" can turn away. */
  moods(): Promise<Outcome<ReturnType<typeof moodChoices>>>
  /** The Painel's sliders and the tag picker's popular tags (#933). */
  panel(): Promise<
    Outcome<{
      sliders: readonly PanelSlider[]
      popularTags: readonly PopularTag[]
      /** The filter sheet's values, before the Climas (#989). */
      browse?: BrowseOptions | null
    }>
  >
  /** The Pessoas `viewer`'s Conta can choose, and the Presentes
   * `attendees` the Session already has. */
  people(
    viewer: string,
    attendees: readonly string[],
  ): Promise<Outcome<SessionPerson[]>>
  /** The list filters in `words`, each a run the Cartaz's acrescentar
   * read as one (#1221), as the Dono `owner` reads them; none it cannot
   * read. */
  filters(words: readonly string[], owner: string): Promise<ReadFields>
  /** Redoes Session `id` with `form`, as the Dono `owner` (a slug); gives
   * the Recomendação's warnings. */
  edit(
    id: string,
    form: SessionRequestEditForm,
    owner: string,
  ): Promise<Outcome<{ warnings: string[] }>>
}

/** The Casa's services and the ones on offer, for the edit's Só o que
 * temos. */
async function householdChoices(
  engine: Engine,
  household: string | undefined,
  viewer: string,
): ReturnType<SessionEdits['ours']> {
  const run = engine.run
  const listed = await run(streamingServices)
  const offered = listed.exitCode === 0 ? listed.output.services : null
  const casa =
    household === undefined
      ? null
      : await run(readHousehold({ household }), { owner: viewer })
  // A Casa gone, or one she is not in, gives no services.
  const theirs = casa?.exitCode === 0 ? casa.output : null
  return {
    household:
      theirs && theirs.services.length > 0
        ? {
            name: theirs.name,
            services: serviceChoices(theirs.services, offered),
          }
        : null,
    offered,
  }
}

/** The Painel's sliders, the popular tags and the browse options. */
async function panelChoices(engine: Engine): ReturnType<SessionEdits['panel']> {
  const run = engine.run
  const [sliders, popular, browse] = await Promise.all([
    run(panelSliders),
    run(popularTags()),
    run(browseOptions),
  ])
  if (sliders.exitCode !== 0) return sliders
  if (popular.exitCode !== 0) return popular
  return {
    exitCode: 0,
    output: {
      sliders: sliders.output,
      popularTags: popular.output.tags,
      browse: browse.exitCode === 0 ? browse.output : null,
    },
  }
}

export function sessionEditsFromEngine(engine: Engine): SessionEdits {
  const run = engine.run
  return {
    draft: async (id) => {
      const read = await run(sessionRequestEditDraft(id))
      if (read.exitCode !== 0) return read
      const { attendees, ...fields } = read.output
      return {
        exitCode: 0,
        output: {
          ...(fields as SessionRequestEditForm),
          attendees: [...attendees],
        },
      }
    },
    ours: (household, viewer) => householdChoices(engine, household, viewer),
    moods: async () => {
      const read = await run(readMoods)
      return read.exitCode === 0
        ? { exitCode: 0, output: moodChoices(read.output) }
        : read
    },
    panel: () => panelChoices(engine),
    people: (viewer, attendees) =>
      sessionPeople(engine, viewer, true, attendees),
    filters: async (words, owner) => {
      const reads = await Promise.all(
        words.map((text) =>
          run(readRequest({ text, fields: ['filters'] }), { owner }),
        ),
      )
      return reads.reduce<ReadFields>((read, done) => {
        if (done.exitCode === 0)
          return mergeReadFields(read, done.output.request)
        logEngineError(done)
        return read
      }, {})
    },
    edit: async (id, form, owner) => {
      const done = await run(editSessionRequest(id, form), { owner })
      return done.exitCode === 0
        ? { exitCode: 0, output: { warnings: [...done.output.warnings] } }
        : done
    },
  }
}

/** A new Session's form (`draft`, kept in a note) as the edit's fields:
 * all but the Presentes, the Regra and the Casa (the Session keeps its
 * own). */
const draftFields = ({
  attendees: _attendees,
  rule: _rule,
  by: _by,
  household: _household,
  kind: _kind,
  anime: _anime,
  ...fields
}: Partial<SessionRequestForm>): SessionRequestEditForm => ({
  moods: [],
  ...fields,
})

/** Why there is no draft: an unknown or told Session; null, logged, for
 * anything else. */
const noDraft = (failed: {
  readonly output: ErrorOutput
}): 'unknown' | 'closed' | null => {
  const { code } = failed.output.error
  if (code === 'unknown_session') return 'unknown'
  if (code === 'closed_session') return 'closed'
  return logged(failed)
}

/** Logs the engine's failure; the page has none to show. */
const logged = (failed: Parameters<typeof logEngineError>[0]): null => {
  logEngineError(failed)
  return null
}

/** The current request with the list filters the Cartaz's acrescentar
 * read (`words`, #1221) added, as the filter sheet adds them; and what
 * they changed, as it was. */
async function withFilters(
  current: SessionRequestEditForm,
  words: readonly string[],
  viewer: string,
  edits: SessionEdits,
) {
  if (words.length === 0) return { fields: current }
  const read = await edits.filters(words, viewer)
  if (Object.keys(read).length === 0) return { fields: current }
  const { filters, tags, onlyTags } = current
  return {
    fields: {
      ...current,
      ...mergeReadFields({ filters, tags, onlyTags }, read),
    },
    filled: { words, before: { filters, onlyTags } },
  }
}

/** The edit page of Session `id` as `viewer` (the logged-in Dono's slug)
 * sees it; null when the engine cannot run here. With `draft`, a new
 * Session's choices ("Continuar nela", #548), the form comes filled with
 * them instead of the current version; with `filters`, the runs of words
 * the Cartaz's acrescentar read as a list filter, the current version
 * comes with them added (#1221). */
export async function sessionEditPage(
  id: string,
  viewer: string,
  edits: SessionEdits,
  draft?: Partial<SessionRequestForm> | null,
  filters: readonly string[] = [],
): Promise<SessionEditPage | null> {
  const current = await edits.draft(id)
  if (current.exitCode !== 0) return noDraft(current)
  const { attendees, household, kind, anime, ...asked } = current.output
  const { fields, filled } = draft
    ? { fields: asked, filled: undefined }
    : await withFilters(asked, filters, viewer, edits)
  if (!attendees.includes(viewer)) return 'absent'
  const moods = await edits.moods()
  if (moods.exitCode !== 0) return logged(moods)
  const people = await edits.people(viewer, attendees)
  if (people.exitCode !== 0) return logged(people)
  const panel = await edits.panel()
  if (panel.exitCode !== 0) return logged(panel)
  const ours = await edits.ours(household, viewer)
  const { browse, ...picker } = panel.output
  return {
    id,
    fields: draft ? draftFields(draft) : fields,
    ...(filled && { filled }),
    attendees: draft?.attendees?.length ? draft.attendees : attendees,
    people: people.output,
    ...moods.output,
    ours,
    ...picker,
    lists: browse
      ? listOptionsOf(browse, moods.output, picker.popularTags)
      : null,
    kind: kind === 'show' ? 'show' : 'film',
    anime: anime === true,
  }
}

// --- the app's -----------------------------------------------------------------

export const appEdits = () => sessionEditsFromEngine(appEngine())

/** The edit page for the app; `draft`, a new Session's choices. */
export const appSessionEditPage = (
  id: string,
  viewer: string,
  draft?: Partial<SessionRequestForm> | null,
  filters?: readonly string[],
) => sessionEditPage(id, viewer, appEdits(), draft, filters)

// A Casa's Coleção (#656): the Casa page reads it as the logged-in Dono (`householdCollection`), and its forms post
// to `/casas/<slug>/colecao`, which puts a film in or takes it out and goes back to the Casa page with what happened
// (`content/household-collection.ts`). A Casa she can no longer see goes to the list (`?erro=casa`), as the other
// Casa forms. Server only.

/** What the Coleção needs from the engine, as the Dono. */
interface HouseholdCollectionPort {
  act(
    household: string,
    action: CollectionAction,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

const householdCollectionFromEngine = (
  engine: Engine,
): HouseholdCollectionPort => ({
  act: (household, action, owner) =>
    engine.run(
      action.kind === 'add'
        ? addToCollection({
            household,
            film: action.film,
            format: action.format,
          })
        : removeFromCollection({ household, film: action.film }),
      { owner: owner.person },
    ),
})

/** `POST /casas/<slug>/colecao`. */
async function householdCollectionAction(
  request: HouseholdCollectionCommand,
  household: string,
  owner: Owner | null,
  port: HouseholdCollectionPort,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}#colecao`)
  const refused = (why: CollectionRefusal) => back(`colecao-erro=${why}`)
  const action = parseCollectionAction(request.data)
  if (typeof action === 'string') return refused(action)
  const done = await port.act(household, action, poster)
  if (done.exitCode === 0)
    return back(`colecao=${action.kind === 'add' ? 'posto' : 'tirado'}`)
  const { code } = done.output.error
  if (code === 'unknown_household')
    return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  if (code === 'unknown_target') return refused('catalogo')
  logEngineError(done)
  return refused(failureOf(done))
}

// --- the app's ---------------------------------------------------------------

const appPort = () => householdCollectionFromEngine(appEngine())

export const serveHouseholdCollection = async (
  request: HouseholdCollectionCommand,
  household: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return householdCollectionAction(request, household, owner, appPort(), origin)
}

// A Casa's Padrões (#489): the form on the Casa page posts to `/casas/<slug>/padroes`, which sets the Casa's defaults
// as the logged-in Dono (`setHouseholdDefaults`) and goes back to the Casa page with `?padroes=salvos`, or
// `?padroes-erro=` with why not. A Casa she can no longer see goes to the list (`?erro=casa`), as the other Casa
// forms. Server only.

const DEFAULT_FIELDS = [
  'moods',
  'noMoods',
  'child',
  'maxDuration',
  'since',
  'until',
  'language',
  'unseen',
  'noSlow',
  'noSad',
  'panel',
] as const satisfies ReadonlyArray<keyof HouseholdDefaults>

/** The defaults the form asks for, or why not. An empty list is no
 * default: `moods: []` is left out. */
export function parseHouseholdDefaults(
  form: HouseholdDefaultsCommand['data'],
): { ok: HouseholdDefaults } | { refused: HouseholdDefaultsRefusal } {
  const parsed = parseRestrictions(form.filters)
  if ('refused' in parsed)
    return {
      refused: isHouseholdDefaultsRefusal(parsed.refused)
        ? parsed.refused
        : 'pedido',
    }
  const defaults: HouseholdDefaults = {}
  for (const field of DEFAULT_FIELDS) {
    const value = parsed.ok[field]
    if (value === undefined || (Array.isArray(value) && value.length === 0))
      continue
    Object.assign(defaults, { [field]: value })
  }
  if (parsed.ok.onlyOurs) Object.assign(defaults, { onlyOurs: {} })
  return { ok: defaults }
}

/** The Climas the form offers: all of them for the Climas, and the ones
 * "Nada de" can turn away (#387); and the Painel's sliders (#505). */
export type DefaultsChoices = {
  moods: string[]
  noMoods: string[]
  sliders: readonly PanelSlider[]
}

/** What the Padrões need from the engine, as the Dono. */
export interface HouseholdDefaultsPort {
  choices(): Promise<Outcome<DefaultsChoices>>
  set(
    household: string,
    defaults: HouseholdDefaults,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

export const householdDefaultsFromEngine = (
  engine: Engine,
): HouseholdDefaultsPort => ({
  choices: async () => {
    const moods = await engine.run(readMoods)
    if (moods.exitCode !== 0) return moods
    const sliders = await engine.run(panelSliders)
    if (sliders.exitCode !== 0) return sliders
    return {
      exitCode: 0,
      output: { ...moodChoices(moods.output), sliders: sliders.output },
    }
  },
  set: (household, defaults, owner) =>
    engine.run(setHouseholdDefaults({ household, defaults }), {
      owner: owner.person,
    }),
})

/** The Climas for the form; null when the engine cannot run (logged). */
export async function defaultsChoices(
  port: HouseholdDefaultsPort,
): Promise<DefaultsChoices | null> {
  const choices = await port.choices()
  if (choices.exitCode === 0) return choices.output
  logEngineError(choices)
  return null
}

/** `POST /casas/<slug>/padroes`. */
async function householdDefaultsAction(
  request: HouseholdDefaultsCommand,
  household: string,
  owner: Owner | null,
  port: HouseholdDefaultsPort,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}#padroes`)
  const refused = (why: HouseholdDefaultsRefusal) => back(`padroes-erro=${why}`)
  const parsed = parseHouseholdDefaults(request.data)
  if ('refused' in parsed) return refused(parsed.refused)
  const done = await port.set(household, parsed.ok, poster)
  if (done.exitCode === 0) return back('padroes=salvos')
  const { code } = done.output.error
  if (code === 'unknown_household')
    return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  if (code === 'invalid_usage') return refused('pedido')
  logEngineError(done)
  return refused(failureOf(done))
}

// --- the app's ---------------------------------------------------------------

const householdsAppPort = () => householdDefaultsFromEngine(appEngine())

export const appDefaultsChoices = () => defaultsChoices(householdsAppPort())

export const serveHouseholdDefaults = async (
  request: HouseholdDefaultsCommand,
  household: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return householdDefaultsAction(
    request,
    household,
    owner,
    householdsAppPort(),
    origin,
  )
}

// The Casa pages (#487): the Dono's Casas, a new one, and a Casa's page with its members. Every read and write runs
// as the logged-in Dono, and the engine shows her only the Casas she is in (#485): to anyone else a Casa does not
// exist, and its page is the 404. A form posts to `/casas/nova/enviar` or `/casas/<slug>/acao`, which goes back to a
// page with what happened. Server only.

/** A Pessoa as the Casa pages show her: her name, and whether she is a
 * Dono (the tag beside her name). */
export type HouseholdPerson = HouseholdMember

/** A Casa in the list: its members by name, in the order they came in. */
export type HouseholdEntry = {
  household: string
  name: string
  members: HouseholdPerson[]
}

/** The Serviços section (#494): the Casa's, and TMDB's services of Brazil
 * to pick from, the most common first (null when TMDB did not answer). */
export type HouseholdServices = {
  chosen: HouseholdService[]
  offered: StreamingService[] | null
}

/** A reaction told in one of the Casa's Sessions, by her name: a Nota
 * from 1 to 10 or a Relato. */
export type HouseholdReaction = {
  name: string
  rating: number | null
  report: 'liked' | 'neutral' | 'disliked' | null
}

/** One of the Casa's Sessions; `film` is the chosen one's title ("um
 * filme fora do Catálogo" without one, #1034), null while open or when
 * nothing was chosen. */
export type HouseholdSessionRow = {
  id: string
  date: string
  open: boolean
  film: string | null
  /** The film's poster (#2988); null without one. */
  poster: string | null
  reactions: HouseholdReaction[]
}

/** A member's Satisfação over the Casa's Sessions, 0 to 1. */
export type HouseholdSatisfaction = {
  person: string
  name: string
  value: number
  sessions: number
}

/** The Sessões section (#492): the Casa's Sessions, the latest first, and
 * the Satisfação of each member who reacted in them. */
export type HouseholdHistoryView = {
  sessions: HouseholdSessionRow[]
  satisfaction: HouseholdSatisfaction[]
  /** The years of the Casa's Retrospectivas on offer (#625). */
  reviewYears: readonly number[]
}

/** What a Casa's page shows: what the app shows too (`HouseholdHome`,
 * #2988), and what only the site draws. */
export type HouseholdPage = HouseholdHome & {
  /** The Dono who created it, by name (the slug when her file is gone). */
  createdBy: string
  /** `YYYY-MM-DD`. */
  createdOn: string
  /** How it is set up, below, was not read: someone else opened this profile
   * (#3677), and either she is not in this Casa or its Pessoa manages none. */
  closed?: true
  /** The Pessoas not in it, who the Dono can put in; null in a profile someone
   * else opened, which puts nobody in a Casa (#3671). */
  others: HouseholdPerson[] | null
  /** What a Session started from it takes (#489). */
  defaults: HouseholdDefaults
  services: HouseholdServices
  /** Its debrid services, at most one key each, in its order (#3447). */
  debrid: readonly HouseholdDebridStatus[]
  /** Whether it may use a Chave do Finder (#3451). */
  platformKey: boolean
  /** Its request for the Chave do Finder (#4022); null with nothing to ask. */
  keyRequest: PlatformKeyRequest | null
  /** When its DeepL key was saved (#1944), or null. */
  deepl: HouseholdDeeplStatus | null
  /** The OpenSubtitles account linked (#1956); null without one. */
  openSubtitles: HouseholdOpenSubtitlesStatus | null
  /** The Acesso compartilhado (#2135), its date written. */
  access: SharedAccess
  /** Null when it did not open (the log says why). */
  tvs: TvDevice[] | null
  history: HouseholdHistoryView | null
}

/** Who reads a Casa: a Dono in it. */
type Reader = Pick<Owner, 'person' | 'borrowed'>

/** What the pages and the forms need from the engine, as the Dono. */
interface Households {
  /** Every Pessoa, to name the members (another Dono's own Pessoa among
   * them too, when she put herself in). */
  people(): Promise<Outcome<HouseholdPerson[]>>
  /** The Pessoas the Dono's Conta has Acesso to (#516, #920): the only
   * ones a picker offers. */
  pickable(owner: Owner): Promise<Outcome<HouseholdPerson[]>>
  /** TMDB's streaming services of Brazil (#494). */
  services(): Promise<Outcome<StreamingServicesJson>>
  tvs(household: string, owner: Reader): Promise<Outcome<TvDevice[]>>
  /** Its Coleção (#656) and the Lista da Casa (#502), the latest first,
   * with their posters; null for one that did not open (logged). */
  films(household: string, owner: Reader): Promise<HouseholdFilms>
  /** The posters of `films`, by id. */
  covers(films: readonly string[]): Promise<Covers>
  /** Its Sessions and the Satisfação over them (#492). */
  history(household: string, owner: Owner): Promise<Outcome<HouseholdHistory>>
  list(owner: Pick<Owner, 'person'>): Promise<Outcome<readonly HouseholdJson[]>>
  read(household: string, owner: Reader): Promise<Outcome<HouseholdJson>>
  debrid(
    household: string,
    owner: Reader,
  ): Promise<Outcome<readonly HouseholdDebridStatus[]>>
  /** Whether it may use a Chave do Finder that plays (#3451). */
  platformKey(household: string, owner: Reader): Promise<Outcome<boolean>>
  /** Its request for one (#4022); null with nothing to ask. */
  keyRequest(
    household: string,
    owner: Reader,
  ): Promise<Outcome<PlatformKeyRequest | null>>
  /** When its DeepL key was saved; null without one or when the engine
   * cannot say (the log says why). */
  deepl(household: string, owner: Reader): Promise<HouseholdDeeplStatus | null>
  openSubtitles(
    household: string,
    owner: Reader,
  ): Promise<Outcome<HouseholdOpenSubtitlesStatus | null>>
  /** Whether the Casa has an Acesso compartilhado, and which (#2135). */
  access(
    household: string,
    owner: Reader,
  ): Promise<Outcome<HouseholdAccessStatus | null>>
  /** The live status of the services it configured (#2132); null for
   * one she is not a Dono member of. */
  serviceStatus(
    household: string,
    owner: Owner,
  ): Promise<ServiceStatuses | null>
  create(input: NewHouseholdForm, owner: Owner): Promise<Outcome<string>>
  act(
    household: string,
    action: HouseholdAction,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

type Covers = Readonly<Record<string, string | null>>

type HouseholdFilms = Pick<HouseholdHome, 'collection' | 'wanted'>

/** The outcome's value through `f`; an error goes on as it is. */
const mapped =
  <A, B>(f: (a: A) => B) =>
  (done: Outcome<A>): Outcome<B> =>
    done.exitCode === 0 ? { exitCode: 0, output: f(done.output) } : done

/** The Pessoas as the Casa pages show them. */
const shown = mapped((people: readonly Person[]) =>
  people.map(({ slug, name, owner }) => ({ person: slug, name, owner })),
)

type KeyAction = Extract<
  HouseholdAction,
  {
    kind:
      | 'services'
      | 'debrid'
      | 'debrid-order'
      | 'debrid-remove'
      | 'debrid-request'
      | 'deepl'
      | 'deepl-remove'
      | 'opensubtitles'
      | 'opensubtitles-remove'
  }
>
type MemberAction = Exclude<HouseholdAction, KeyAction>
type As = { owner: string }

const KEY_ACTIONS: ReadonlySet<string> = new Set<KeyAction['kind']>([
  'services',
  'debrid',
  'debrid-order',
  'debrid-remove',
  'debrid-request',
  'deepl',
  'deepl-remove',
  'opensubtitles',
  'opensubtitles-remove',
])
const isKeyAction = (action: HouseholdAction): action is KeyAction =>
  KEY_ACTIONS.has(action.kind)

/** Deletes the Casa and, with it, the subtitles kept only for it (map
 * #2650). */
async function deletedHousehold(engine: Engine, household: string, as: As) {
  const done = await engine.run(deleteHousehold({ household }), as)
  if (done.exitCode === 0) {
    forgetHouseholdSubtitles(household)
    accessChanged(household)
  }
  return done
}

/** The Casa's name and who is in it. */
function memberAction(
  engine: Engine,
  household: string,
  action: MemberAction,
  as: As,
): Promise<Outcome<unknown>> {
  switch (action.kind) {
    case 'rename':
      return engine.run(renameHousehold({ household, name: action.name }), as)
    case 'add':
      return engine.run(
        addHouseholdMember({ household, person: action.person }),
        as,
      )
    case 'remove':
      return engine.run(
        removeHouseholdMember({ household, person: action.person }),
        as,
      )
    case 'delete':
      return deletedHousehold(engine, household, as)
  }
}

/** Asks an admin for the Chave do Finder (#4022), and tells them only of a new
 * request. */
async function keyRequestAction(engine: Engine, household: string, as: As) {
  const done = await engine.run(requestPlatformKey({ household }), as)
  if (done.exitCode === 0 && done.output.fresh) keyRequested(household)
  return done
}

/** The Casa's Serviços and keys: the debrid ones (#2134, #3447), DeepL's (#1944,
 * #2133) and the OpenSubtitles login (#1956). */
function keyAction(
  engine: Engine,
  household: string,
  action: KeyAction,
  as: As,
  clock: ServiceClock,
): Promise<Outcome<unknown>> {
  if (action.kind === 'services')
    return engine.run(
      setHouseholdServices({ household, services: action.services }),
      as,
    )
  if (action.kind === 'debrid-order')
    return engine.run(
      orderHouseholdDebrid({ household, services: action.services }),
      as,
    )
  if (action.kind === 'debrid-request')
    return keyRequestAction(engine, household, as)
  const run = (effect: Parameters<Engine['run']>[0]) => () =>
    engine.run(effect, as)
  const [service, steps] = serviceChange(household, action, run)
  return keyChange(engine, household, as, clock, service, steps)
}

/** Which service a key action changes, and how. */
function serviceChange(
  household: string,
  action: Exclude<
    KeyAction,
    { kind: 'services' | 'debrid-order' | 'debrid-request' }
  >,
  run: (effect: Parameters<Engine['run']>[0]) => KeyChange['write'],
): [Service, KeyChange] {
  switch (action.kind) {
    case 'debrid-remove':
      return [
        'debrid',
        {
          write: run(
            removeHouseholdDebrid({ household, service: action.service }),
          ),
        },
      ]
    case 'deepl-remove':
      return ['deepl', { write: run(removeHouseholdDeepl({ household })) }]
    case 'opensubtitles-remove':
      return [
        'opensubtitles',
        { write: run(removeHouseholdOpenSubtitles({ household })) },
      ]
    case 'debrid': {
      const { service, key } = action
      return [
        'debrid',
        {
          check: (signal) => debridStatus(service, key, signal),
          write: run(setHouseholdDebrid({ household, service, key })),
          saved: () => keySaved({ service, key }),
        },
      ]
    }
    case 'deepl':
      return [
        'deepl',
        {
          check: (signal) => deeplStatus(action.key.trim(), signal),
          write: run(setHouseholdDeepl({ household, key: action.key })),
        },
      ]
    case 'opensubtitles': {
      const login = { username: action.username, password: action.password }
      return [
        'opensubtitles',
        {
          check: (signal) => openSubtitlesStatus(login, signal),
          write: run(setHouseholdOpenSubtitles({ household, ...login })),
        },
      ]
    }
  }
}

/** A service's login or key saved, with the check its service runs on it
 * first, or removed. */
type KeyChange = {
  check?: ServiceCheck<unknown>
  write: () => Promise<Outcome<unknown>>
  /** Once it is written. */
  saved?: () => void
}

/** What the form says when the service does not take the login or key. */
const NOT_TAKEN: Record<Service, string> = {
  opensubtitles: 'o OpenSubtitles não aceitou o login',
  debrid: 'o serviço de debrid não aceitou a chave',
  deepl: 'o DeepL não aceitou a chave',
}

/** Saves or removes the Casa's login or key of `service`, for a Dono of
 * the Casa only: a new one is kept only when its service takes it. Once
 * the change went through, the Casa's cached status of that service is
 * forgotten (#2132). */
async function keyChange(
  engine: Engine,
  household: string,
  as: As,
  clock: ServiceClock,
  service: Service,
  { check, write, saved }: KeyChange,
): Promise<Outcome<unknown>> {
  if (check) {
    const read = await engine.run(readHousehold({ household }), as)
    if (read.exitCode !== 0) return read
    const checked = await checkService(service, check, clock)
    if (checked.state !== 'active') return refused(service, checked.state)
  }
  const done = await write()
  if (done.exitCode === 0) {
    forgetServiceStatus(household, service)
    saved?.()
  }
  return done
}

/** The Coleção and the Lista da Casa with their posters. */
async function filmsOf(
  covers: Households['covers'],
  collection: Outcome<CollectionJson>,
  wanted: Outcome<HouseholdList>,
): Promise<HouseholdFilms> {
  for (const read of [collection, wanted])
    if (read.exitCode !== 0) logEngineError(read)
  const owned = succeeded(collection)?.films
  const listed = succeeded(wanted)?.films
  const films = [...(owned ?? []), ...(listed ?? [])].map(({ film }) => film)
  const posters = await covers([...new Set(films)])
  const poster = (film: string) => posters[film] ?? null
  return {
    collection:
      owned?.map((row) => ({ ...row, poster: poster(row.film) })) ?? null,
    wanted:
      listed?.map(({ film, title, year, addedByName, addedOn }) => ({
        film,
        title,
        year,
        addedByName,
        addedOn,
        poster: poster(film),
      })) ?? null,
  }
}

const coversFrom =
  (engine: Engine) =>
  async (films: readonly string[]): Promise<Covers> =>
    films.length === 0
      ? {}
      : (succeeded(await engine.run(filmCovers({ films }))) ?? {})

async function householdFilms(
  engine: Engine,
  covers: ReturnType<typeof coversFrom>,
  household: string,
  owner: Reader,
) {
  const as = { owner: owner.person }
  const [collection, wanted] = await Promise.all([
    engine.run(householdCollection({ household }), as),
    engine.run(readHouseholdList({ household }), as),
  ])
  return filmsOf(covers, collection, wanted)
}

export function householdsFromEngine(
  engine: Engine,
  clock: ServiceClock = SYSTEM_CLOCK,
): Households {
  const covers = coversFrom(engine)
  return {
    people: () => engine.run(readPeople).then(shown),
    pickable: (owner) =>
      engine.run(readVisiblePeople, { owner: owner.person }).then(shown),
    services: () => engine.run(streamingServices),
    tvs: (household, owner) =>
      engine.run(householdTvs(household), { owner: owner.person }),
    films: (household, owner) =>
      householdFilms(engine, covers, household, owner),
    covers,
    history: (household, owner) =>
      engine.run(householdHistory({ household }), { owner: owner.person }),
    list: (owner) =>
      engine
        .run(listHouseholds({}), { owner: owner.person })
        .then(mapped((list) => list.households)),
    read: (household, owner) =>
      engine.run(readHousehold({ household }), { owner: owner.person }),
    debrid: (household, owner) =>
      engine.run(readHouseholdDebrid({ household }), { owner: owner.person }),
    platformKey: (household, owner) =>
      engine.run(householdPlatformKey({ household }), { owner: owner.person }),
    keyRequest: (household, owner) =>
      engine.run(platformKeyRequest({ household }), { owner: owner.person }),
    deepl: async (household, owner) => {
      const read = await engine.run(readHouseholdDeepl({ household }), {
        owner: owner.person,
      })
      return read.exitCode === 0 ? read.output : failed(read)
    },
    openSubtitles: (household, owner) =>
      engine.run(readHouseholdOpenSubtitles({ household }), {
        owner: owner.person,
      }),
    access: (household, owner) =>
      engine.run(readHouseholdAccess({ household }), { owner: owner.person }),
    serviceStatus: (household, owner) =>
      serviceStatuses(engine, household, owner, clock),
    create: (input, owner) =>
      engine
        .run(createHousehold(input), { owner: owner.person })
        .then(mapped((made) => made.household)),
    act: (household, action, owner) => {
      const as = { owner: owner.person }
      return isKeyAction(action)
        ? keyAction(engine, household, action, as, clock)
        : memberAction(engine, household, action, as)
    },
  }
}

/** The value of an outcome that went through; null otherwise (the page
 * leaves out what did not open). */
const succeeded = <A>(outcome: Outcome<A>): A | null =>
  outcome.exitCode === 0 ? outcome.output : null

/** The service refused the login or key, or could not be asked (#1956,
 * #2133, #2134): the form goes back saying which, and nothing is kept. */
const refused = (
  service: Service,
  why: 'refused' | 'unavailable',
): Outcome<never> => ({
  exitCode: 2,
  output: {
    error: {
      code: 'invalid_usage',
      message: NOT_TAKEN[service],
      reason: `${service}_${why}` as const,
    },
  },
})

/** The members by name; one whose file is gone keeps her slug. */
export const householdMembers = (
  household: HouseholdJson,
  people: readonly HouseholdPerson[],
): HouseholdPerson[] =>
  household.members.map(
    (slug) =>
      people.find((p) => p.person === slug) ?? {
        person: slug,
        name: slug,
        owner: false,
      },
  )

const entryOf = (
  household: HouseholdJson,
  people: readonly HouseholdPerson[],
): HouseholdEntry => ({
  household: household.household,
  name: household.name,
  members: householdMembers(household, people),
})

/** `/casas`: the Casas the Dono is in, by name; null when the engine
 * cannot run here (the log says why). */
async function householdsList(
  households: Households,
  owner: Pick<Owner, 'person'>,
): Promise<HouseholdEntry[] | null> {
  const [list, people] = await Promise.all([
    households.list(owner),
    households.people(),
  ])
  if (list.exitCode !== 0) return failed(list)
  if (people.exitCode !== 0) return failed(people)
  return list.output.map((h) => entryOf(h, people.output))
}

/** `/casas/nova`: the Pessoas the Dono can put in a new Casa (everyone
 * but her, who is always in it); null when the engine cannot run. */
async function newHouseholdPage(
  households: Households,
  owner: Owner,
): Promise<HouseholdPerson[] | null> {
  const people = await households.pickable(owner)
  if (people.exitCode !== 0) return failed(people)
  return people.output.filter((p) => p.person !== owner.person)
}

/** What was read of a Casa for the site's page and the app's (#2988). */
type HouseholdReads = {
  household: HouseholdJson
  people: readonly HouseholdPerson[]
  services: HouseholdServices
  home: HouseholdHome
  closed?: true
  debrid: readonly HouseholdDebridStatus[]
  deepl: HouseholdDeeplStatus | null
  openSubtitles: HouseholdOpenSubtitlesStatus | null
  access: SharedAccess
  tvs: TvDevice[] | null
}

/** The Casa as the site, the phone and the TV show it, read as one of its
 * Donos; `unknown` when she is in none by that name, null when the engine
 * cannot run. */
async function readHome(
  slug: string,
  households: Households,
  owner: Reader,
): Promise<HouseholdReads | 'unknown' | null> {
  const [found, people, listed, films, ...technical] = await Promise.all([
    households.read(slug, owner),
    households.people(),
    households.services(),
    households.films(slug, owner),
    households.debrid(slug, owner),
    households.deepl(slug, owner),
    households.openSubtitles(slug, owner),
    households.access(slug, owner).then(sharedAccess),
    households.tvs(slug, owner),
  ])
  if (found.exitCode !== 0)
    return found.output.error.code === 'unknown_household'
      ? 'unknown'
      : failed(found)
  if (people.exitCode !== 0) return failed(people)
  const services = servicesOf(found.output, listed)
  const reads = {
    household: found.output,
    people: people.output,
    services,
    ...(owner.borrowed &&
      technical[0].exitCode !== 0 && { closed: true as const }),
    ...technicalReads(technical),
  }
  return {
    ...reads,
    home: {
      ...entryOf(found.output, people.output),
      services: { chosen: services.chosen },
      ...films,
      technical: technicalState(reads),
    },
  }
}

type TechnicalReads = Pick<
  HouseholdReads,
  'debrid' | 'deepl' | 'openSubtitles' | 'access' | 'tvs'
>

const technicalReads = ([debrid, deepl, openSubtitles, access, tvs]: [
  Outcome<readonly HouseholdDebridStatus[]>,
  HouseholdDeeplStatus | null,
  Outcome<HouseholdOpenSubtitlesStatus | null>,
  SharedAccess,
  Outcome<TvDevice[]>,
]): TechnicalReads => ({
  debrid: succeeded(debrid) ?? [],
  deepl,
  openSubtitles: succeeded(openSubtitles),
  access,
  tvs: succeeded(tvs),
})

const technicalState = ({
  debrid,
  deepl,
  openSubtitles,
  access,
  tvs,
}: TechnicalReads): TechnicalState => ({
  access: access.opened && access.status !== null,
  devices: tvs?.length ?? null,
  debrid: debrid[0]?.service ?? null,
  debridKeys: debrid.map(({ service, plays }) => ({ service, plays })),
  deepl: deepl !== null,
  openSubtitles: openSubtitles !== null,
})

/** `/casas/<slug>`: the Casa, `unknown` when there is none the Dono is in
 * (the 404), null when the engine cannot run. */
async function householdPage(
  household: string,
  households: Households,
  owner: Owner,
): Promise<HouseholdPage | 'unknown' | null> {
  const [read, platformKey, keyRequest, pickable, history] = await Promise.all([
    readHome(household, households, owner),
    households.platformKey(household, owner),
    households.keyRequest(household, owner),
    households.pickable(owner),
    households.history(household, owner),
  ])
  if (read === null || read === 'unknown') return read
  if (pickable.exitCode !== 0) return failed(pickable)
  const { household: h, people, services, home, ...technical } = read
  const members = new Set(h.members)
  return {
    ...home,
    ...technical,
    platformKey: valueOrCode('platform key', platformKey) ?? false,
    keyRequest: valueOrCode('key request', keyRequest) ?? null,
    createdBy: presenteName(
      h.createdBy,
      new Map(people.map((p) => [p.person, p.name])),
    ),
    createdOn: h.createdOn,
    others: owner.borrowed
      ? null
      : pickable.output.filter((p) => !members.has(p.person)),
    defaults: h.defaults,
    services,
    history: await historyOf(households, history, people),
  }
}

/** The Casa of a paired device (#2988), for anyone on it: what it has and
 * what is on, read as one of the Donos in it. It changes nothing, so it
 * asks no code. */
async function deviceHome(engine: Engine, token: string) {
  const paired = await engine.run(tvProfiles(token))
  if (paired.exitCode !== 0) return result(paired)
  const { household, profiles } = paired.output
  const households = householdsFromEngine(engine)
  const people = await households.people()
  const owner =
    people.exitCode === 0 &&
    people.output.find(
      (p) => p.owner && profiles.some((one) => one.person === p.person),
    )
  const read = owner && (await readHome(household, households, owner))
  return read && read !== 'unknown'
    ? response(read.home)
    : response({ error: 'unavailable' }, 503)
}

/** The Casa's Sessions with names for slugs and the posters of what they
 * saw; null when they did not open (logged). */
async function historyOf(
  households: Households,
  history: Outcome<HouseholdHistory>,
  people: readonly HouseholdPerson[],
): Promise<HouseholdHistoryView | null> {
  if (history.exitCode !== 0) return failed(history)
  const nameOf = (slug: string) =>
    people.find((p) => p.person === slug)?.name ?? slug
  const { sessions, satisfaction, reviewYears } = history.output
  const posters = await households.covers([
    ...new Set(sessions.flatMap((s) => s.chosen ?? [])),
  ])
  return {
    sessions: sessions.map((s) => ({
      id: s.id,
      date: s.date,
      open: s.open,
      film:
        s.chosen === null ? null : (s.chosenTitle ?? HISTORY.outsideCatalog),
      poster: (s.chosen !== null && posters[s.chosen]) || null,
      reactions: s.reactions.map((r) => ({
        name: nameOf(r.person),
        rating: r.rating,
        report: r.report,
      })),
    })),
    satisfaction: satisfaction.flatMap((m) =>
      m.satisfaction === null
        ? []
        : [
            {
              person: m.person,
              name: nameOf(m.person),
              value: m.satisfaction,
              sessions: m.sessions,
            },
          ],
    ),
    reviewYears,
  }
}

/** The Casa's Serviços by name, and the list to pick from; without the
 * list (the log says why when it failed), each keeps its id. */
export function servicesOf(
  household: HouseholdJson,
  services: Outcome<StreamingServicesJson>,
): HouseholdServices {
  if (services.exitCode !== 0) logEngineError(services)
  const offered = services.exitCode === 0 ? services.output.services : null
  return {
    chosen: serviceChoices(household.services, offered),
    offered: offered === null ? null : [...offered],
  }
}

const failed = (outcome: { output: ErrorOutput }): null => {
  logEngineError(outcome)
  return null
}

/** The form's reason for each of the engine's that a Casa form can meet;
 * the rest are a failure, which the log explains. */
const REFUSALS: Partial<Record<ErrorReason, HouseholdRefusal>> = {
  name_required: 'nome',
  name_too_long: 'nome-longo',
  not_member: 'fora',
  last_owner: 'ultimo-dono',
  unknown_service: 'servico',
  opensubtitles_login: 'login-opensubtitles',
  opensubtitles_refused: 'opensubtitles-recusado',
  opensubtitles_unavailable: 'opensubtitles-fora',
  debrid_refused: 'debrid-recusado',
  debrid_unavailable: 'debrid-fora',
  deepl_refused: 'deepl-recusado',
  deepl_unavailable: 'deepl-fora',
  key_not_needed: 'chave-dispensada',
}

function refusalOf(outcome: { output: ErrorOutput }): HouseholdRefusal {
  const { code, reason } = outcome.output.error
  const refusal = reason === undefined ? undefined : REFUSALS[reason]
  if (refusal !== undefined) return refusal
  if (code === 'unknown_person' || code === 'ambiguous_person') return 'pessoa'
  if (code === 'source_unavailable') return 'servicos-fora'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The list, saying the Casa a form was about is gone. */
const goneTo = () => destination(`${HOUSEHOLDS_PATH}?erro=casa`)

/** `POST /casas/nova/enviar`: creates the Casa as the logged-in Dono, with
 * her in it, and opens its page (`?feito=criada`); refused, back to the
 * form with why and the name typed. */
async function householdCreateAction(
  request: HouseholdCreateCommand,
  owner: Owner | null,
  households: Households,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const refused = (refusal: HouseholdRefusal) => {
    const params = new URLSearchParams({ erro: refusal })
    const name = form.name?.trim() || undefined
    if (name !== undefined) params.set('nome', name)
    return destination(`${NEW_HOUSEHOLD_PATH}?${params.toString()}`)
  }
  const input = parseNewHousehold(form)
  if (typeof input === 'string') return refused(input)
  const made = await households.create(input, poster)
  if (made.exitCode !== 0) return refused(refusalOf(made))
  newcomerAdded()
  return destination(`${householdPath(made.output)}?feito=criada`)
}

const NOTICES: Record<
  Exclude<HouseholdAction['kind'], 'delete'>,
  HouseholdNotice
> = {
  rename: 'renomeada',
  add: 'posta',
  remove: 'tirada',
  services: 'servicos',
  debrid: 'debrid',
  'debrid-order': 'debrid-ordem',
  'debrid-remove': 'debrid-removido',
  'debrid-request': 'debrid-pedido',
  deepl: 'deepl',
  'deepl-remove': 'deepl-removido',
  opensubtitles: 'opensubtitles',
  'opensubtitles-remove': 'opensubtitles-removido',
}

/** Where a form of a Casa hears back: a service's own, on that service's
 * page of Ajustes técnicos (#3204); one that removed it, on their list. */
function answerPage(household: string, action = '') {
  const [service] = /^(debrid|deepl|opensubtitles)/.exec(action) ?? []
  if (!service) return householdPath(household) + '?'
  return (
    householdTechnicalPath(
      household,
      action.endsWith('-remover') ? undefined : service,
    ) + '&'
  )
}

/** `POST /casas/<slug>/acao`: runs the form's action on the Casa as the
 * logged-in Dono and goes back to its page with what happened. A deleted
 * Casa goes to the list (`?feito=excluida`), and so does one the Dono can
 * no longer see (`?erro=casa`): she took herself out, or it is gone. */
async function householdAction(
  request: Pick<HouseholdActionCommand, 'headers' | 'data'>,
  household: string,
  owner: Owner | null,
  households: Households,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = answerPage(household, request.data.action)
  const back = (query: string) => destination(page + query)
  const action = parseHouseholdAction(request.data)
  if (typeof action === 'string') return back(`erro=${action}`)
  const done = await households.act(household, action, poster)
  if (done.exitCode !== 0)
    return done.output.error.code === 'unknown_household'
      ? goneTo()
      : back(`erro=${refusalOf(done)}`)
  if (action.kind === 'add') newcomerAdded()
  if (action.kind === 'delete')
    return destination(`${HOUSEHOLDS_PATH}?feito=excluida`)
  if (action.kind === 'remove' && action.person === poster.person)
    return destination(HOUSEHOLDS_PATH)
  return back(`feito=${NOTICES[action.kind]}`)
}

// --- the app's ---------------------------------------------------------------

const appHouseholds = () => householdsFromEngine(appEngine())

export const appHouseholdsList = (owner: Owner) =>
  householdsList(appHouseholds(), owner)

/** The Casas she may ask the Chave do Finder for (#4022), for the guide's
 * link; one that does not open is left out, and the log says why. */
export async function keyRequestPlaces(
  households: Pick<Households, 'list' | 'keyRequest'>,
  owner: Owner,
): Promise<{ household: string; name: string }[]> {
  const list = await households.list(owner)
  if (list.exitCode !== 0) return failed(list) ?? []
  const asked = await Promise.all(
    list.output.map(async ({ household, name }) => {
      const read = await households.keyRequest(household, owner)
      const request = valueOrCode('key request', read)
      return request?.requestedOn === null ? [{ household, name }] : []
    }),
  )
  return asked.flat()
}

export const appKeyRequestPlaces = (owner: Owner) =>
  keyRequestPlaces(appHouseholds(), owner)

export const appNewHouseholdPage = (owner: Owner) =>
  newHouseholdPage(appHouseholds(), owner)

export const appHouseholdPage = (household: string, owner: Owner) =>
  householdPage(household, appHouseholds(), owner)

/** A Casa's name as `owner` sees it, or its slug. */
export async function appHouseholdName(household: string, owner: Owner) {
  const found = await appEngine().run(readHousehold({ household }), {
    owner: owner.person,
  })
  return found.exitCode === 0 ? found.output.name : household
}

export async function appHouseholdServiceStatus(
  household: string,
  owner: Owner,
) {
  const status = await appHouseholds().serviceStatus(household, owner)
  return status && { ...status, subtitleProviders: subtitleProviders() }
}

export const serveHouseholdCreate = async (request: HouseholdCreateCommand) => {
  const { owner, origin } = await identity(request.http)
  return householdCreateAction(request, owner, appHouseholds(), origin)
}

export const serveHouseholdAction = async (
  request: HouseholdActionCommand,
  household: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const action = parseHouseholdAction(request.data)
  if (typeof action !== 'string' && action.kind === 'add') ownSignInOf(poster)
  if (typeof action !== 'string' && action.kind === 'delete') {
    ownSignInOf(poster)
    const prompt = confirmation(request.http, {
      action: 'casa',
      target: household,
      input: request.data,
    })
    if (prompt) return destination(prompt)
  }
  return runHouseholdAction(request, household, poster, origin)
}

/** A form of the Casa's page over the app's engine, its Google done. */
export const runHouseholdAction = (
  request: Pick<HouseholdActionCommand, 'headers' | 'data'>,
  household: string,
  owner: Owner | null,
  origin: string | undefined,
) => householdAction(request, household, owner, appHouseholds(), origin)

// Finder TV (#1810, ADR 0014): a TV shows a code and QR, a Dono member
// confirms it at `/tv` and picks the Casa, and the TV collects a device
// token bound to that Casa, with which it reads the members as profiles,
// their Prateleiras, opens a Sessão, confirms Hoje é este and records what
// they watched (`/api/tv/<action>`).

const invalid = () => response({ error: 'invalid_request' }, 400)
const isStart = (body: unknown) =>
  typeof body === 'object' && body !== null && 'start' in body
/** Whether a report of how something played says it is longer than any is:
 * nothing of it is read. */
const isTooLong = (request: Request, action: string) =>
  action === 'desfecho' &&
  Number(request.headers.get('content-length')) > MOST_BYTES
/** A client's report of a playback start (#4329), which `source` told, or of how a source played:
 * kept, or no report at all. */
async function outcomeAnswer(engine: Engine, body: unknown, source: string) {
  const done = new Response(null, { status: 204 })
  if (!isStart(body)) return recordOutcome(body) ? done : invalid()
  const kept = await keepStart(engine, body, source)
  if (kept === 'invalid') return invalid()
  if (kept === 'busy') return response({ error: 'busy' }, 429)
  if (kept.exitCode === 0) return done
  logEngineError(kept)
  return result(kept)
}
const expired = () => response({ error: 'expired' }, 410)

type Exchange = {
  readonly now: () => number
  readonly codes: ReturnType<typeof tvCodes>
  readonly attempts: AttemptLimit
}

type CodeStep =
  | 'issue'
  | 'confirm'
  | 'approve'
  | 'release'
  | 'collect'
  | 'sweep'

/** Why a code did not work, for the log: never the code, a token or a name. */
function codeFailed(step: CodeStep, reason: string) {
  console.warn(`tv pairing: ${step}: ${reason}`)
}

/** `run` with the store, or `unavailable` when it cannot be used. */
function withCodes<A>(step: CodeStep, run: () => A): A | 'unavailable' {
  try {
    return run()
  } catch (error) {
    // SQLite's number for what went wrong; its text may quote what was kept.
    const { errcode } = error as { errcode?: number }
    codeFailed(step, `unavailable ${errcode ?? (error as Error).name}`)
    return 'unavailable'
  }
}

/** The TV asks again later, and keeps the code it shows. */
const codesOut = () => response({ error: 'unavailable' }, 503)

function start(
  { codes }: Exchange,
  origin: string,
  client: string,
  device: string | null,
  installation: string | undefined,
  webName: string | undefined,
) {
  const phone = device === 'android-phone'
  const issued = withCodes('issue', () =>
    codes.issue({
      phone,
      target: device === 'android-tv' || webName !== undefined,
      client,
      installation,
      webName,
    }),
  )
  if (issued === 'unavailable') return codesOut()
  if (!issued) return response({ error: 'busy' }, 429)
  const url =
    origin + '/tv?codigo=' + issued.code + (phone ? '&celular=sim' : '')
  return response({
    ...issued,
    url,
    qrSvg: renderSVG(url),
    expiresIn: CODE_LIFETIME,
    interval: 5,
  })
}

function poll({ codes }: Exchange, token: string, web: boolean) {
  const collected = withCodes('collect', () => codes.collect(token, web))
  if (typeof collected === 'object') return response(collected)
  if (collected === 'forbidden') return forbidden()
  if (collected === 'pending') return response({ status: 'pending' }, 202)
  if (collected === 'unavailable') return codesOut()
  codeFailed('collect', collected)
  return expired()
}

/** `browser`: what a TV remembers of the browser that confirms; `client`: its
 * network. */
type Confirming = TvApprover & { browser?: string | null; client?: string }

/** The grant of what waits, by who confirms: a Conta puts it in a Casa of its
 * own to stay, and a browser of a Casa in that one, while its password is the
 * one the browser entered by (#4068). */
const pairs = (
  household: string,
  { target, installation, webName }: Reserved,
  { access, account, person }: TvApprover,
  engine: Engine,
) => {
  const web = webName !== undefined
  return access
    ? engine.run(pairSignedIn(access, target, installation, undefined, web))
    : engine.run(pairTv(household, target, installation, web), {
        owner: person,
        ...(account !== undefined && { account }),
      })
}

/** Where who confirmed goes on: the Casa, in the profile that is open. The
 * Ajustes técnicos are closed to a browser nobody signed in to, and the Casa
 * itself to a profile that is not in it. */
async function afterPairing(
  household: string,
  { access, person, account, watching = person }: TvApprover,
  engine: Engine,
  done: 'celular' | 'tv',
) {
  if (access) return householdPath(household) + '?feito=' + done
  if (watching !== person) {
    const casa = await engine.run(readHousehold({ household }), {
      owner: person,
      ...(account !== undefined && { account }),
    })
    if (casa.exitCode !== 0) logEngineError(casa)
    else if (!casa.output.members.includes(watching)) return HOUSEHOLDS_PATH
  }
  return householdTechnicalPath(household) + '&feito=' + done
}

/** Leaves the grant for the TV to collect. A code that ended, or a store that
 * failed, while the Casa was written takes the device out again: nobody could
 * collect it. Gives the error the Dono is shown, or null once it is kept. */
async function keepGrant(
  codes: Exchange['codes'],
  { code, lease }: { code: string; lease: number },
  household: string,
  grant: { deviceToken: string; id: string },
  engine: Engine,
) {
  const kept = withCodes('approve', () =>
    codes.approve(code, lease, household, grant),
  )
  if (kept === true) return null
  if (kept === false) codeFailed('approve', 'expired')
  const undone = await engine.run(signOutDevice(grant.deviceToken))
  if (undone.exitCode !== 0) {
    // The sweep takes it out later, by the Casa and the id alone.
    codeFailed('approve', 'device stays: ' + undone.output.error.code)
    withCodes('approve', () => codes.strand({ household, id: grant.id }))
  }
  return kept === 'unavailable' ? 'casa' : 'codigo'
}

/** Who a wrong guess counts against. Everyone in the Casa may be on one
 * profile there: a browser waits alone. */
const guesserOf = (by: Confirming) =>
  by.access ? 'casa ' + by.client : by.person

/** Reserves the code before the Casa is written, so nobody else confirms it
 * meanwhile. Gives the reservation, or the error the Dono is shown. */
function reserveCode(
  { codes, attempts, now }: Exchange,
  code: string,
  guesser: string,
): Reserved | { error: string } {
  if (attempts.waiting(guesser, now())) return { error: 'limite' }
  const entry = withCodes('confirm', () => codes.reserve(code))
  if (entry === 'unavailable') return { error: 'casa' }
  if (typeof entry !== 'string') return entry
  codeFailed('confirm', entry)
  // A code another confirmation holds was typed right.
  if (entry !== 'reserved') attempts.wrong(guesser, now())
  return { error: 'codigo' }
}

/** Puts the reserved code's device in the Casa and leaves its grant: where
 * who confirmed goes, and whether the grant was kept. */
async function pairReserved(
  codes: Exchange['codes'],
  { code, household }: { code: string; household: string },
  entry: Reserved,
  by: Confirming,
  engine: Engine,
): Promise<{ to: string; kept: boolean }> {
  const paired = await pairs(household, entry, by, engine)
  if (paired.exitCode !== 0) {
    codeFailed('approve', paired.output.error.code)
    return { to: '/tv?erro=casa', kept: false }
  }
  if (entry.webName)
    await introduce(engine, paired.output.deviceToken, entry.webName, {
      browser: by.browser,
      person: by.person,
    })
  const refused = await keepGrant(
    codes,
    { code, lease: entry.lease },
    household,
    paired.output,
    engine,
  )
  if (refused) return { to: '/tv?erro=' + refused, kept: false }
  const done = entry.phone ? 'celular' : 'tv'
  return { to: await afterPairing(household, by, engine, done), kept: true }
}

async function confirm(
  exchange: Exchange,
  target: { code: string; household: string },
  by: Confirming,
  engine: Engine,
) {
  const entry = reserveCode(exchange, target.code, guesserOf(by))
  if ('error' in entry) return destination('/tv?erro=' + entry.error)
  let kept = false
  try {
    const paired = await pairReserved(exchange.codes, target, entry, by, engine)
    kept = paired.kept
    return destination(paired.to)
  } finally {
    if (!kept)
      withCodes('release', () =>
        exchange.codes.release(target.code, entry.lease),
      )
  }
}

/** Takes the TVs that never came for their grant out of their Casas (#4636).
 * One that fails waits for the next sweep, of either server. */
async function sweepUncollected({ codes }: Exchange, engine: Engine) {
  const left = withCodes('sweep', codes.uncollected)
  if (left === 'unavailable') return
  await Promise.all(
    left.map(async ({ household, id }) => {
      const done = await engine.run(removeUncollectedDevice(household, id))
      if (done.exitCode === 0) withCodes('sweep', () => codes.removed(id))
      else codeFailed('sweep', done.output.error.code)
    }),
  )
}

/** What a TV's page gets with its grant (#4024): its name in Aparelhos, and
 * the browser that approved it as a remote. The TV is in the Casa without
 * them, so one that fails only says so in the log. */
async function introduce(
  engine: Engine,
  token: string,
  name: string,
  { browser, person }: { browser?: string | null; person: string },
) {
  const told = [
    await engine.run(nameDevice(token, name, true)),
    ...(browser
      ? [await engine.run(rememberRemote(token, browser, person))]
      : []),
  ]
  for (const done of told)
    if (done.exitCode !== 0)
      console.warn('TV page not introduced:', done.output.error.code)
}

/** One server's side of the handshake. The codes are in a store every server
 * shares (`server/tv-codes.ts`); the rest is this process's. Never put the poll
 * token or device token in a URL. */
export function tvPairing(
  now: () => number = Date.now,
  secret?: () => Uint8Array,
) {
  const ephemeral = randomBytes(32)
  const exchange: Exchange = {
    now,
    codes: tvCodes(now),
    attempts: attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 }),
  }
  return {
    handoffs: continuations(now),
    delivery: viewingGrants(secret ?? (() => ephemeral)),
    admin: administration(
      now,
      householdsFromEngine,
      servicesOf,
      householdMembers,
    ),
    start: (
      origin: string,
      client: string,
      device: string | null = null,
      installation?: string,
      webName?: string,
    ) => start(exchange, origin, client, device, installation, webName),
    poll: (token: string, web = false) => poll(exchange, token, web),
    confirm: (
      code: string,
      household: string,
      by: Confirming,
      engine: Engine,
    ) => confirm(exchange, { code, household }, by, engine),
    sweep: (engine: Engine) => sweepUncollected(exchange, engine),
    /** Lets go of the codes' store, as a server that stops does: for tests. */
    close: () => {
      exchange.codes.close()
    },
  }
}

const pairing = tvPairing(Date.now, finderSigningKey)

/** How often the server takes out the TVs that never came for their grant. */
const UNCOLLECTED_SWEEP_MS = 10 * 60_000

/** Sweeps them now and every `UNCOLLECTED_SWEEP_MS`, without holding the
 * process. */
export function startUncollectedSweep() {
  const sweep = () => void pairing.sweep(appEngine())
  sweep()
  setInterval(sweep, UNCOLLECTED_SWEEP_MS).unref()
}

export const approveOwnProfile = pairing.admin.approveSelf

/** Desconectar and Limpar. */
export async function tvAction(
  request: Pick<TvCommand, 'headers' | 'data'>,
  owner: Owner | null,
  origin: string | undefined,
  engine: Engine,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { household, device, unused } = request.data
  if (!household || !/^[a-z0-9-]+$/.test(household) || !(unused || device))
    return destination('/tv?erro=casa')
  if (unused) {
    const cleaned = await engine.run(
      disconnectUnused(household, unused.split(',')),
      { owner: poster.person },
    )
    if (cleaned.exitCode !== 0) return destination('/tv?erro=casa')
    accessChanged(household)
    return destination(
      householdTechnicalPath(household) +
        (cleaned.output.disconnected ? '&feito=limpos' : ''),
    )
  }
  const result = await engine.run(revokeTv(household, device!), {
    owner: poster.person,
  })
  if (result.exitCode === 0) accessChanged(household)
  return destination(
    result.exitCode === 0
      ? householdTechnicalPath(household) + '&feito=desconectada'
      : '/tv?erro=casa',
  )
}

/** Conectar TV, by whoever is in the Casa (#4068). A browser that entered with
 * its password names no Casa: it is in one. */
export async function tvConfirmAction(
  request: Pick<TvConfirmCommand, 'headers' | 'data'>,
  by: Confirming | null,
  origin: string | undefined,
  engine: Engine,
  exchange: ReturnType<typeof tvPairing>,
): Promise<Result> {
  const poster = authorize(request, by, origin)
  if (isResult(poster)) return poster
  const own = poster.access?.household
  const { code, household = own } = request.data
  if (
    !household ||
    !/^[a-z0-9-]+$/.test(household) ||
    (own !== undefined && household !== own)
  )
    return destination('/tv?erro=casa')
  return exchange.confirm(
    code?.trim().toUpperCase() ?? '',
    household,
    poster,
    engine,
  )
}

export async function serveTvAction(request: TvCommand) {
  const { owner, origin } = await identity(request.http)
  return tvAction(request, owner, origin, appEngine())
}

export async function serveTvConfirmAction(request: TvConfirmCommand) {
  const { http } = request
  const by = await tvApprover(http)
  const confirming = by && {
    ...by,
    browser: authFromEnvironment().browserRemote(http),
    client: clientNetworkHash(http),
  }
  const { APP_ORIGIN: origin } = serverEnv()
  // By who is in, and not as the profile that is open.
  const engine = appSignedEngine()
  return tvConfirmAction(request, confirming, origin, engine, pairing)
}

/** The Casas `/tv` offers whoever may confirm there: those of the Conta that
 * signed in, or the one this browser is in. */
export async function appTvHouseholds(
  request: Request,
): Promise<HouseholdEntry[] | null> {
  const by = await tvApprover(request)
  if (!by) throw new Error(OWNER_REQUIRED)
  const { access, person, account } = by
  if (!access) {
    const signed = appSignedEngine()
    const engine: Engine = {
      ...signed,
      run: (effect, options) => signed.run(effect, { account, ...options }),
    }
    return householdsList(householdsFromEngine(engine), { person })
  }
  const casa = await appEngine().run(
    readHousehold({ household: access.household }),
    { owner: person },
  )
  // Its names are for who confirms to know the Casa: nobody else's.
  return casa.exitCode === 0 ? [entryOf(casa.output, [])] : failed(casa)
}

async function deviceGuide(engine: Engine) {
  const [panel, moods] = await Promise.all([
    panelChoices(engine),
    engine.run(readMoods),
  ])
  if (panel.exitCode !== 0) return result(panel)
  if (moods.exitCode !== 0) return result(moods)
  const { browse, sliders, popularTags } = panel.output
  if (!browse) return response({ error: 'unavailable' }, 503)
  const choices = moodChoices(moods.output)
  return response({
    lists: listOptionsOf(browse, choices, popularTags),
    moods: choices.moods,
    sliders,
  })
}

async function deviceFilmRequest(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) {
  if (body.seeds !== undefined)
    return seedsAnswer(await deviceSeeds(engine, token, body.seeds))
  if (typeof body.repeat === 'string')
    return result(await deviceRepeat(engine, token, body.repeat))
  if ('prepare' in body) return prepareDeviceGroup(engine, token, body.prepare)
  if (
    body.guide === undefined &&
    body.request === undefined &&
    strings(body.attendees)
  )
    return openDeviceGroup(engine, token, body, body.attendees)
  const profiles = await engine.run(tvProfiles(token))
  if (profiles.exitCode !== 0) return result(profiles)
  if (body.guide === true) return deviceGuide(engine)
  return submitDeviceRequest(engine, token, body)
}

const seedsAnswer = (seeds: Awaited<ReturnType<typeof deviceSeeds>>) =>
  seeds ? result(seeds) : invalid()

function prepareDeviceGroup(engine: Engine, token: string, prepare: unknown) {
  const asked = askedAhead(prepare)
  return asked ? prepareGroupHome(engine, token, token, asked) : invalid()
}

/** Opens a group's Sessão on a device: its home, and everyone's rows behind
 * it. */
async function openDeviceGroup(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
  attendees: readonly string[],
) {
  // Only an attendee can choose the names. Override even a conflicting
  // body.person from readBy, falling back to the session owner without one.
  const reader = attendees.find((person) => person === body.chooser)
  const opened = await engine.run(tvSession(token, attendees), { reader })
  // An older app does not say who chooses: she is the first.
  const chooser = reader ?? attendees[0]
  if (opened.exitCode === 0 && chooser !== undefined)
    remakeBehind(engine, token, { attendees, chooser })
  if (opened.exitCode === 0) void prepareGroupExplore(engine, token, attendees)
  return groupShelf(engine, reader, opened)
}

/** The rows of each one in a Sessão just opened, made ahead of who asks for
 * them, so nobody waits: when it fails, whoever asks has them computed then,
 * and the log has the code. */
const remakeBehind = (
  engine: Engine,
  access: BrowserAccess | string,
  group: { attendees: readonly string[]; chooser: string },
) =>
  void engine
    .run(remakeTvHomes(access, group))
    .then((outcome) => valueOrCode('remakeTvHomes', outcome))

/** The first page of a group's Explorar, made before she opens it (Falha 134).
 * Only for a group whose PINs were checked. */
async function prepareGroupExplore(
  engine: Engine,
  token: string,
  [person = '', ...group]: readonly string[],
  signal?: AbortSignal,
) {
  const casa = valueOrCode('tvProfiles', await engine.run(tvProfiles(token)))
  if (!casa) return
  const search = await childSearch(
    engine,
    [person, ...group],
    discoverySearch({}),
  )
  const made = await engine.run(
    prepareGroupRecommendation(
      groupRequest(person, group, casa.household, search, true),
    ),
    { signal },
  )
  if (!signal?.aborted) valueOrCode('prepareGroupRecommendation', made)
}

const askedAhead = (asked: unknown) =>
  object(asked) && strings(asked.attendees) && typeof asked.chooser === 'string'
    ? { attendees: asked.attendees, chooser: asked.chooser }
    : null

const groupKey = (attendees: readonly string[], chooser: string) =>
  JSON.stringify([attendees, chooser])

/** The group each device or browser of a Casa has being made ahead: one. */
const makingAhead = new Map<
  string,
  { group: string; stop: AbortController; ended: Promise<unknown> }
>()

/** Início of the group she is still putting together, made ahead (#4869). It
 * answers at once: the app asks one Sessão at a time, and the open that follows
 * would wait behind this one instead of taking what it has. A group she changed
 * is given up for the new one (#4902): the engine makes one at a time, and
 * would refuse the one she goes in with. `asker` is whose choice it is. */
function prepareGroupHome(
  engine: Engine,
  access: BrowserAccess | string,
  asker: string,
  { attendees, chooser }: NonNullable<ReturnType<typeof askedAhead>>,
) {
  const group = groupKey(attendees, chooser)
  const before = makingAhead.get(asker)
  if (before?.group === group) return response({})
  before?.stop.abort()
  const stop = new AbortController()
  const make = async () => {
    await before?.ended
    if (stop.signal.aborted) return
    const made = await engine.run(
      prepareTvHome(access, { attendees, chooser }),
      {
        signal: stop.signal,
      },
    )
    // One given up is no failure.
    if (stop.signal.aborted) return
    const ready = valueOrCode('prepareTvHome', made)
    // The site's Casa lists a group from its Sessão.
    if (ready !== null && typeof access === 'string')
      await prepareGroupExplore(engine, access, attendees, stop.signal)
  }
  const mine = { group, stop, ended: make() }
  makingAhead.set(asker, mine)
  void mine.ended.then(() => {
    if (makingAhead.get(asker) === mine) makingAhead.delete(asker)
  })
  return response({})
}

/** A group's Recomendação for its home, each title with the list of the
 * `chooser`'s it is on (#2841): her marks are the card menu's. She is one
 * of the group, whose PINs `tvSession` has checked. */
async function groupShelf(
  engine: Engine,
  chooser: string | undefined,
  read: Outcome<{ films: readonly { id: string }[] }>,
) {
  if (read.exitCode !== 0 || chooser === undefined) return result(read)
  const films = await withMarks(engine, chooser, read.output.films)
  return response({ ...read.output, films })
}

async function submitDeviceRequest(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) {
  const form = deviceRequestFields(body)
  if (!form) return invalid()
  const parsed = parseSessionRequest(form)
  // The app opens the field (#2956). A 200: its native side drops the body
  // of a 400, and an older app fails the same with no `session`.
  if ('refused' in parsed)
    return response({ films: [], refused: parsed.refused })
  const { attendees, ...options } = parsed.ok
  if (!options.request)
    return result(await engine.run(tvSession(token, attendees, options)))
  // A Casa can only read the film criteria. Its roster and PIN checks stay with tvSession.
  const read = await engine.run(
    readRequest({
      text: options.request,
      // A new Sessão has no kind yet: her words may say it.
      fields: [...deviceCriteria, 'kind'],
    }),
  )
  if (read.exitCode !== 0) return result(read)
  return result(
    await engine.run(
      tvSession(
        token,
        attendees,
        mergeReadFields(read.output.request, options),
      ),
    ),
  )
}

/** The gate's refusals (#2610, #2611), which the clients show as they are. */
const gateRefusal = (reason?: string) =>
  reason === 'playback_off' || reason === 'playback_terms'

function result(done: Outcome<unknown>) {
  if (done.exitCode === 0) return response(done.output)
  const { reason } = done.output.error
  if (reason === 'profile_locked' || gateRefusal(reason))
    return playbackDenied(done.output.error)
  switch (done.output.error.code) {
    case 'unknown_household':
    case 'not_found':
      return response({ error: 'unauthorized' }, 401)
    case 'invalid_usage':
    case 'unknown_target':
    case 'closed_session':
      return invalid()
    default:
      return response({ error: 'unavailable' }, 503)
  }
}

const viewer = (v: unknown): v is TvViewer =>
  object(v) &&
  typeof v.person === 'string' &&
  (v.rating === undefined || typeof v.rating === 'number')

type PlaybackSource = Record<string, unknown>

function fileLink(data: unknown, file: string, key: string) {
  if (
    !object(data) ||
    data.status !== 'success' ||
    !Array.isArray(data.content)
  )
    return null
  const match: unknown = data.content.find(
    (entry: unknown) =>
      object(entry) && entry.type === 'file' && entry.id === file,
  )
  return object(match) ? directLink(match.link, key) : null
}

function providerFile(source: PlaybackSource, key: string) {
  const { folder, file } = source
  if (
    typeof folder !== 'string' ||
    !folder ||
    typeof file !== 'string' ||
    !file ||
    folder.includes(key)
  )
    return null
  return { folder, file, key }
}

async function premiumize(
  { folder, file, key }: NonNullable<ReturnType<typeof providerFile>>,
  signal: AbortSignal,
) {
  const endpoint = new URL('https://www.premiumize.me/api/folder/list')
  endpoint.searchParams.set('id', folder)
  try {
    const reply = await fetch(endpoint, {
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
      signal,
    })
    if (!reply.ok)
      return addonFailure(
        reply.status === 401
          ? 'invalid_key'
          : reply.status === 403
            ? 'provider_denied'
            : 'provider_unavailable',
      )
    const data: unknown = await reply.json()
    if (
      !object(data) ||
      data.status !== 'success' ||
      !Array.isArray(data.content)
    )
      return addonFailure('provider_unavailable')
    return fileLink(data, file, key)
  } catch {
    return addonFailure('provider_unavailable')
  }
}

const positive = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0

const validOffset = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const validId = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && pattern.test(value)

export const validFilmId = (value: unknown): value is string =>
  validId(value, /^tt[0-9]{7,10}$/)

function playbackTarget({ household, film }: Record<string, unknown>) {
  if (!validId(household, /^[a-z0-9-]+$/) || !validFilmId(film)) return null
  // A Casa's browser plays nothing of another (#4068).
  return playableHere([{ household }]).length ? { household, film } : null
}

function playbackRequest(body: Record<string, unknown>) {
  const { season, episode, quality, attendees, from = 0 } = body
  if (castCode(body) === undefined || !validDownloadQuality(quality))
    return null
  const target = playbackTarget(body)
  if (!target || !strings(attendees) || !validOffset(from)) return null
  return { ...target, attendees, from, season, episode, quality }
}

function playbackSources(target: PlaybackSource, quality?: number) {
  const matches = (source: PlaybackSource) =>
    (quality === undefined || source.quality === quality) &&
    ['household', 'film', 'season', 'episode'].every(
      (key) => source[key] === target[key],
    )
  return configuredSources()?.filter(matches) ?? null
}

function configuredSources(): PlaybackSource[] | null {
  try {
    const sources: unknown = JSON.parse(
      process.env.FILMES_PLAYBACK_SOURCES ?? 'null',
    )
    return Array.isArray(sources) ? sources.filter(object) : null
  } catch {
    return null
  }
}

export async function episodeHouseholds(
  run: Engine['run'],
  viewer: string,
  film: string,
  members: readonly { household: string }[],
  preferred?: string,
) {
  const sources = (configuredSources() ?? []).filter((s) => s.film === film)
  const houses = new Set(sources.map((s) => s.household))
  const credentials = new Map<string, PlaybackCredential>()
  const load = async ({ household }: { household: string }) => {
    if (!houses.has(household)) return
    const grant = playbackCredential(household, [viewer], null)
    const access = await run(grant, { owner: viewer })
    if (access.exitCode === 0) credentials.set(household, access.output)
  }
  await Promise.all(members.map(load))
  const available: Record<string, string> = {}
  for (const source of sources) {
    const { household, season, episode } = source
    if (
      typeof household !== 'string' ||
      !positive(season) ||
      !positive(episode)
    )
      continue
    const credential = credentials.get(household)
    if (credential === undefined || !authorizedSource(source, credential))
      continue
    const key = `${season}:${episode}`
    if (!available[key] || household === preferred) available[key] = household
  }
  return available
}

/** A page of Para ver (#3682), for each of its routes: including shows without a source. */
export const ownToWatch = (
  engine: Engine,
  whose: Parameters<typeof toWatchPage>[1],
  asked: Readonly<Record<string, unknown>>,
) => toWatchPage(engine, whose, asked, logEngineError, episodeAvailability())

export function episodeAvailability() {
  const key = (...parts: unknown[]) => JSON.stringify(parts)
  const sources = Map.groupBy(configuredSources() ?? [], (s) =>
    key(s.household, s.film, s.season, s.episode),
  )
  return (
    household: string,
    film: string,
    season: number,
    episode: number,
    credential: PlaybackCredential,
  ) => {
    if (dynamicSources() && credential?.plays) return true
    const options = sources.get(key(household, film, season, episode)) ?? []
    return options.some((source) => authorizedSource(source, credential))
  }
}

export const hasFilmSource = (household: string, film: string) =>
  Boolean(playbackSources({ household, film })?.length)

type PlaybackKey = {
  service: string
  key: string
  plays?: boolean
  /** A Chave do Finder (ADR 0020). */
  platform?: true
  /** What names the key to whoever got a file from it. */
  reference?: string
}
/** The Casa's first key, with its `others` that play (#3455), and the Chave do
 * Finder for when all of those fail is the `fallback` (#3451). */
type PlaybackCredential =
  | (PlaybackKey & { others?: PlaybackKey[]; fallback?: PlaybackKey })
  | null
const dynamicSources = () => process.env.FILMES_PLAYBACK_SOURCES === undefined
/** Her Casas an admin let play (#2610): the others show no play action. */
export async function playingHouseholds<H extends { household: string }>(
  run: Engine['run'],
  members: readonly H[],
) {
  const open = await Promise.all(
    members.map(async (h) => (await run(playbackGate(h.household))).output),
  )
  return members.filter((_, index) => open[index] === 'open')
}
export async function addonHousehold(
  run: Engine['run'],
  viewer: string,
  members: readonly { household: string }[],
  preferred?: string,
) {
  if (!dynamicSources()) return
  // Every Casa she reads gets sources: torrents, or a debrid where it has one.
  // A Casa's browser plays in that one alone (#4068).
  const read = await Promise.all(
    playableHere(members).map(async ({ household }) => {
      const debrid = await run(playsThroughDebrid(household), {
        owner: viewer,
      })
      return debrid.exitCode === 0
        ? { household, debrid: debrid.output }
        : undefined
    }),
  )
  const open = read.filter((h) => h !== undefined)
  return (
    open.find((h) => h.household === preferred) ??
    open.find((h) => h.debrid) ??
    open[0]
  )?.household
}

async function selectedEpisode(
  engine: Engine,
  { film, season, episode }: Pick<Media, 'film' | 'season' | 'episode'>,
) {
  const airDates = episodeMapping({ film, season, episode }) !== undefined
  const show = await engine.run(
    showEpisodes({ show: film, whole: true, airDates }),
  )
  if (show.exitCode !== 0) {
    console.error('engine: episode lookup:', show.output.error.code)
    return
  }
  return unambiguousEpisodes(show.output.episodes).find(
    (e) => e.season === season && e.number === episode,
  )
}

async function validEpisode(engine: Engine, request: PlaybackRequest) {
  if (request.season === undefined) return true
  const selected = await selectedEpisode(engine, request)
  if (!selected) return false
  if (episodeMapping(request)) {
    const { episode, airDate } = selected
    request.catalogEpisode = { episode, airDate }
  }
  return true
}
type ProviderDiagnostic = {
  diagnostic?: string
  upstreamStatus?: number
  upstreamCode?: number
}

function providerLog(
  origin: string | undefined,
  { upstreamStatus: status, upstreamCode: code }: ProviderDiagnostic,
) {
  if (!origin) return []
  return status !== undefined &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
    ? [origin, status, ...(code === undefined ? [] : [code])]
    : [origin]
}

/** A resolver failure; `tried` says how many sources did not open (#2092). */
function addonFailure(
  error: string,
  tried?: number,
  { left, ...details }: ProviderDiagnostic & { left?: true } = {},
) {
  const diagnostic = resolverOrigin(details.diagnostic)
  if (error === 'file_restricted') return response({ error, tried, left }, 451)
  const status = error === 'no_source' ? 404 : error === 'preparing' ? 409 : 502
  const answer = response({ error, tried, left }, status)
  if (status === 502) {
    const known = NAMED_FAILURES.includes(error)
    // Keep the legacy body and status. A gateway may replace a 502 body.
    if (known) answer.headers.set('X-Finder-Error', error)
    console.warn(
      'Finder resolver 502',
      known ? error : 'other',
      ...providerLog(diagnostic, details),
    )
  }
  if (diagnostic) answer.headers.set('Finder-Resolver', diagnostic)
  return answer
}
async function addonTitle(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
) {
  if (body.resolution !== undefined && !validResolution(body.resolution))
    return null
  const [title, valid] = await Promise.all([
    engine.run(filmTileMeta([request.film]), { reader: request.attendees[0] }),
    validEpisode(engine, request),
  ])
  if (!valid || title.exitCode !== 0 || !title.output.length) return null
  return titleLine(title.output[0])
}
function addonAuthorization(
  authorize: () => Promise<Outcome<PlaybackCredential>>,
  keys: readonly OpenDebrid[],
) {
  /** The key that opened the file, or before that any it may open through. */
  return async function check(client?: DebridClient) {
    const current = await authorize()
    if (current.exitCode !== 0) return playbackDenied(current.output.error)
    const { output } = current
    const mine = [output, ...(output?.others ?? []), output?.fallback]
    const may = keys.some(
      (one) =>
        (!client || one.client === client) &&
        mine.some((k) => k?.plays && k.key === one.key),
    )
    return may ? null : forbidden()
  }
}

/** A continuation is not a successful play. Only clients that requested
 * one file at a time understand it. */
function unavailableFile({
  fileId,
  next,
  remaining,
}: {
  fileId?: string
  next: number
  remaining?: number
}) {
  if (remaining === undefined) return response({ error: 'no_source' }, 404)
  return response(
    { advance: { fileId, next, reason: 'no_source', remaining } },
    202,
  )
}

/** The debrid the Casa plays through, its own or the Finder's, for one
 * request. */
type OpenDebrid = { client: DebridClient; key: string; reference?: string }
/** The ones it may play through: the Casa's keys, in its order, and for when
 * all of those fail the Chave do Finder; or a Chave do Finder alone. */
type OpenDebrids = { own: OpenDebrid[]; fallback?: OpenDebrid }

/** What the keys answered, and how their accounts failed if all did
 * (#3451). */
type KeyAnswer = { answer: Response; failure?: DebridFailureKind }

const stalledIn = (failures: ReadonlyMap<string, string>) =>
  [...failures].flatMap(([file, why]) => (why === 'file_stalled' ? [file] : []))

type PlaybackRecovery = {
  /** The files are ranked for a converter that is down (#4917). */
  converterDown?: boolean
  failures: Map<string, string>
  /** The file the play waits for, while the debrid downloads it. */
  preparation: Preparation
  waiter: Waiter
  /** The recordings that this play left out (#4331). */
  recordings?: Set<string>
  signal: AbortSignal | undefined
  from: PlayedFrom
  resume?: ResumeCount
  lists: ListTime
  passesOver?: (file: string) => void
  /** For a receiver that still starts (#4334): what counts only once a player
   * has the answer. */
  ahead?: NonNullable<SourceOptions['ahead']> & {
    plays?: (from: PlayedFrom) => Promise<void>
    resumes?: () => void
    /** Whether the files would still be ranked by the same converter. */
    stands?: () => boolean
  }
}

/** What a client from before the wait has of the file it waits for (#4669). It
 * plays no file that it was once told is being prepared, and asks for the next at
 * once: so it is told of none by its name, and of no list, and each answer takes
 * about as long as a client that waits lets pass between two. */
const STAND_IN = 'preparing-'
const isStandIn = (id: string) => id.startsWith(STAND_IN)
const OLDER_WAIT_MS = 10_000
/** It counts down from the first answer, and stops at none. */
const NO_END = 1_000_000

/** Whether `ms` passed before the client left. */
function pause(ms: number, signal: AbortSignal | undefined) {
  const { promise, resolve } = Promise.withResolvers<boolean>()
  const timer = setTimeout(() => resolve(true), ms)
  const leave = () => resolve(false)
  if (signal?.aborted) leave()
  signal?.addEventListener('abort', leave, { once: true })
  return promise.finally(() => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', leave)
  })
}

/** The answer while the debrid downloads the file: a client that knows of the wait
 * (`waits`) is told which one, and when nobody can tell how it goes. One from
 * before that ends with "está preparando" then, and has "Tentar novamente"; one
 * without steps, a TV's page or Cast, asks again by itself, for 2 minutes. */
async function waitAnswer(
  { from }: PlaybackRequest,
  body: Record<string, unknown>,
  {
    advance,
    error,
  }: { advance?: { reason: string; remaining: number }; error?: string },
  { preparation, signal }: PlaybackRecovery,
) {
  const stepped = advance?.reason === 'preparing' && advance.remaining === 0
  if (!stepped && error !== 'preparing') return undefined
  if (body.waits === true)
    return stepped
      ? undefined
      : response({ error: 'preparing', ...preparation }, 409)
  if (!stepped || preparation.unknown)
    return response({ error: 'preparing' }, 409)
  await pause(OLDER_WAIT_MS, signal)
  return standInAnswer(from, body)
}

/** The file that is waited for, under a name that the client never had. */
function standInAnswer(next: number, body: Record<string, unknown>) {
  const [failed, links] = [body.failedFiles, body.links].map((list) =>
    strings(list) ? list : [],
  )
  const before = failed!.filter(isStandIn).length
  return response(
    {
      advance: {
        fileId: STAND_IN + String(before + 1),
        next,
        reason: 'preparing',
        links,
        remaining: NO_END,
      },
    },
    202,
  )
}

async function addonPlayback(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  keys: readonly OpenDebrid[],
  authorize: () => Promise<Outcome<PlaybackCredential>>,
  recovery: PlaybackRecovery,
): Promise<Response | KeyAnswer> {
  const title = await addonTitle(engine, request, body)
  if (!title) return invalid()
  const clients = keys.map(({ client }) => client)
  const check = addonAuthorization(authorize, keys)
  // The app may ask the Casa's own debrids for its torrents too (#3245).
  const readyDebrid =
    (devicePlays(body).engine && clients.some((c) => !c.cachedOnly)) ||
    undefined
  if (listing(body)) {
    const found = await refreshAddon(request, clients, {
      ...sourceOptions(body, request),
      ...recovery,
    })
    if (found.error !== undefined)
      return { answer: addonFailure(found.error), failure: found.failure }
    return (
      (await check()) ??
      response(
        playbackOptions(found.choices, request.household, body, undefined),
      )
    )
  }
  const resolved = await resolveAddon(
    request,
    clients,
    {
      ...sourceOptions(body, request),
      ...recovery,
      playing: { player: recovery.from.player, title: titleOf(body) },
    },
    check,
  )
  if (resolved instanceof Response) return resolved
  const waits = await waitAnswer(request, body, resolved, recovery)
  if (waits) return waits
  if (resolved.advance)
    return response(
      {
        advance: {
          ...resolved.advance,
          unsure: recovery.preparation.unsure,
          unknown: recovery.preparation.unknown,
        },
        readyDebrid,
        // A device that checks files side by side goes on by itself (#2699).
        ...(body.check === true &&
          playbackOptions(
            resolved.choices,
            request.household,
            body,
            undefined,
          )),
      },
      202,
    )
  if (resolved.error !== undefined)
    return {
      answer: addonFailure(resolved.error, resolved.tried, resolved),
      failure: resolved.failure,
    }
  if (resolved.link)
    return linkAnswer(engine, request, body, resolved, title, () => check())
  if (resolved.independent)
    return torrentAnswer(
      engine,
      request,
      body,
      {
        selected: resolved.independent,
        options: sourceOptions(body),
        choices: resolved.choices,
        title,
        step: {
          remaining: resolved.remaining,
          more: resolved.more,
          skipped: resolved.skipped || undefined,
          rejectedFiles: resolved.rejectedFiles,
          readyDebrid,
        },
      },
      check,
    )
  const { url, client } = resolved
  if (!url) return unavailableFile(resolved)
  const { key, reference } = keys.find((one) => one.client === client)!
  const [extras, denied] = await Promise.all([
    episodeExtras(engine, request, body, {
      service: client.service,
      key,
      plays: true,
    }),
    check(client),
  ])
  if (denied) return denied
  const plays = async (from: PlayedFrom) => {
    // A Chave do Finder opened it, for a player still there (#3452).
    if (client.cachedOnly && !recovery.signal?.aborted)
      await countOpen(engine, request.household, playedTitle(body))
    playStarts(playId(from, body), client, from.network)
    // Any client's play teaches the next one, on every device (#5010).
    learnBeside(resolved, url, client, resolved.learned)
    if (body.browser === true && client.converted)
      openedForPage(resolved.download, resolved.tracksIds?.[0])
  }
  if (recovery.ahead) recovery.ahead.plays = plays
  else await plays(recovery.from)
  return response({
    url,
    deliveryAttempt: deliveryReceipt(
      request,
      body,
      resolved,
      url,
      client.service,
    ),
    remaining: resolved.remaining,
    more: resolved.more,
    linkId: resolved.linkId,
    size: resolved.size,
    // What later asks about this file, `conversao`, say of the key (#3450).
    debridRef: reference,
    fileId: resolved.fileId,
    rejectedFiles: resolved.rejectedFiles,
    readyDebrid,
    ...addonSource(resolved, request, body),
    // The page plays the link at once, and asks no converter (#3315).
    selfSufficient: resolved.selfSufficient,
    converts: resolved.converts,
    converterDown:
      (body.browser === true && resolved.converterDown) || undefined,
    converterFailedFile:
      (body.browser === true && resolved.converterFailedFile) || undefined,
    converterLast:
      (body.browser === true && resolved.converterLast) || undefined,
    proxy: debridPath(request, body, client, resolved),
    // What the page may ask `conversao` for (#2879).
    download: body.browser === true ? resolved.download : undefined,
    // What it may ask `legendas` by, to have the file's own times (#5449).
    fileLines:
      body.browser === true
        ? rememberOpened(request.household, { url, ours: true })
        : undefined,
    audio: resolved.audio,
    title: body.title === true ? title : undefined,
    ...audioExtras(extras, request, audioFileKey(resolved.file ?? url)),
  })
}

/** A torrent the device plays itself, and who watches checked again before
 * the answer: on a Casa without debrid (#2568), or one of the Casa's addons
 * ranked ahead of its debrid or ready while the debrid still fetches it
 * (#2578). */
async function torrentAnswer(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  {
    selected,
    options,
    choices,
    title,
    step,
  }: {
    selected: Stream & { next: number }
    options: ReturnType<typeof sourceOptions>
    choices: Choice[]
    title: string
    step: {
      remaining?: number
      /** Addons still answer: the client asks for the rest of the list
       * (#3239). */
      more?: boolean
      skipped?: number
      rejectedFiles?: string[]
      /** The device may ask the Casa's debrid for the file too (#3245). */
      readyDebrid?: boolean
    }
  },
  check: () => Promise<Response | null> = async () => null,
) {
  const [extras, denied] = await Promise.all([
    episodeExtras(engine, request, body, torrentCredential),
    check(),
  ])
  if (denied) return denied
  return response({
    ...step,
    deliveryAttempt: deliveryFor(request, body).issue(selected, 'torrent'),
    ...torrentDetails(
      selected,
      options,
      body.title === true ? title : undefined,
    ),
    beside: besideTorrents(selected, choices, request, body),
    ...audioExtras(
      extras,
      request,
      audioFileKey({ infoHash: selected.hash, fileIdx: selected.index ?? 0 }),
    ),
    ...playbackOptions(choices, request.household, body, selected.resolution),
  })
}

type LinkedFile = NonNullable<
  Awaited<ReturnType<typeof directOrPeerFile>>['linked']
>
type VideoLink = Pick<
  Parameters<typeof issueVideo>[0],
  'url' | 'headers' | 'serverOnly' | 'allowRequest' | 'hls'
>

const isOfAnother = (account: string | undefined, request: PlaybackRequest) =>
  Boolean(account) &&
  (request[playbackAccount] !== account || requestAccount() !== account)

/** What this server reads of the link, for whoever may read it. */
function linkTarget(
  { url, headers, allowRequest }: VideoLink,
  account: string | undefined,
) {
  if (!account) return { url, headers, source: 'direct', allowRequest }
  return {
    url,
    headers,
    source: 'direct',
    // The same profile may be borrowed later. Recheck the login for every
    // CORS fallback request, including redirects and seeks.
    allowRequest: (at: URL) =>
      requestAccount() === account && (allowRequest?.(at) ?? true),
  }
}

/** Where the player reads the link, or nothing when a private one has nobody
 * or nowhere to be read by. */
function linkPlace(
  link: VideoLink,
  account: string | undefined,
  request: PlaybackRequest,
  body: Record<string, unknown>,
) {
  const target = linkTarget(link, account)
  if (!link.serverOnly) {
    const proxy = videoPath(request, body, target)
    return { url: link.url, headers: proxy ? undefined : link.headers, proxy }
  }
  const origin = serverEnv().APP_ORIGIN
  const viewer = request.deviceViewer ?? request.viewer
  if (!viewer || !origin) {
    console.warn('Finder private video missing viewer or origin')
    return undefined
  }
  const own = issueVideo({ ...target, viewer, serverOnly: true, hls: link.hls })
  return { url: new URL(own, origin).href }
}

/** Whether the page reads a private file by itself. The local Motor cannot
 * present a session cookie: keep the original tracks in the page's same-origin
 * reader even when a Motor is installed. */
const readsInPage = (
  native: boolean,
  request: PlaybackRequest,
  body: Record<string, unknown>,
) =>
  !native &&
  !request.deviceViewer &&
  !capabilitiesOf(body.capabilities)?.cast &&
  (body.browser === true || body.motor === true)

/** The key of a link's file, which for a private one says nothing of it. */
const linkKey = ({ url, serverOnly }: VideoLink, account: string | undefined) =>
  serverOnly || account
    ? 'link:/' +
      createHash('sha256')
        .update(account ?? '')
        .update(url)
        .digest('hex')
    : audioFileKey(url)

/** A link of an addon that answered the server (#3602), and who watches
 * checked again before the answer, with the headers the app sends with it. A
 * page that cannot play it as it is reads it, through this server when its
 * host does not let it (#3619), and is told no headers. */
async function linkAnswer(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  {
    link: answered,
    choices,
    skipped,
    native,
    ...step
  }: LinkedFile & {
    choices: Choice[]
    remaining?: number
    more?: boolean
    rejectedFiles?: string[]
  },
  title: string,
  check: () => Promise<Response | null> = async () => null,
) {
  const [extras, denied] = await Promise.all([
    episodeExtras(engine, request, body, torrentCredential),
    check(),
  ])
  if (denied) return denied
  const link: VideoLink = answered
  const account = answered[playbackAccount]
  if (isOfAnother(account, request)) {
    console.warn('Finder personal video account mismatch')
    return response({ error: 'no_source' }, 404)
  }
  const place = linkPlace(link, account, request, body)
  if (!place) return response({ error: 'no_source' }, 404)
  const inPage = link.serverOnly && readsInPage(native, request, body)
  return response({
    ...place,
    deliveryAttempt: deliveryReceipt(
      request,
      body,
      { ...step, choices },
      link.url,
    ),
    ...step,
    ...addonSource({ ...step, choices, skipped, native }, request, body),
    ...(inPage && { remux: undefined, file: place.url, container: 'direct' }),
    selfSufficient: (body.browser === true && native) || undefined,
    // A Casa-wide handle cannot enforce a private link's per-read policy.
    fileLines:
      body.browser === true &&
      !link.serverOnly &&
      !account &&
      !link.allowRequest
        ? rememberOpened(request.household, {
            url: link.url,
            headers: link.headers,
          })
        : undefined,
    title: body.title === true ? title : undefined,
    ...audioExtras(extras, request, linkKey(link, account)),
  })
}

/** What the player learns of a debrid's file beside its link. */
function addonSource(
  resolved: {
    next: number
    native: boolean
    skipped: number
    resolution?: unknown
    choices: Choice[]
  },
  request: PlaybackRequest,
  body: Record<string, unknown>,
) {
  return {
    manualFallback: true,
    skipped: resolved.skipped || undefined,
    // A browser plays it through the remux on its computer, or tries it as
    // it is and falls back (#1940).
    remux:
      (body.browser === true || body.motor === true) && !resolved.native
        ? true
        : undefined,
    next: resolved.next,
    ...playbackOptions(
      resolved.choices,
      request.household,
      body,
      resolved.resolution,
    ),
  }
}

/** The title's original languages, which `sourceAnswer` read, for a profile
 * that asks for the original (#2702); `original` alone when nobody knows. */
const originalOf = ({ originalAudio: known }: Record<string, unknown>) =>
  strings(known) && known.length ? known : 'original'

/** The ranked files, none opened: `refresh` asks the addons again, and `list`
 * takes what the last minutes kept (#2803: a device getting ready). */
const listing = (body: Record<string, unknown>) =>
  body.refresh === true || body.list === true

/** The play a request is part of, from a client that can ask for the late
 * files afterwards: it names each play with an id of its own (`play`), so two
 * devices on one title never share numbers (#3359). With it, who watches and
 * what changes the order of the whole list. Its files keep their numbers while
 * addons still answer (#3239). A client that names none, as the app did until
 * 1.2.0-beta.30, gets the whole list. */
function playOf(body: Record<string, unknown>) {
  const title = playedTitle(body)
  if (title === undefined) return undefined
  const { avoidAudio, maxResolution, pickedQuality, exactQuality } = body
  return JSON.stringify([
    title,
    avoidAudio,
    maxResolution,
    Boolean(pickedQuality),
    exactQuality,
    Boolean(body.anyAudio),
    body.marksAudio === true && body.audio,
  ])
}

/** The title of the play the client names, whatever file or quality it asks
 * for; undefined from a client that names none. */
function playedTitle({ play, ...body }: Record<string, unknown>) {
  if (!validId(play, /^[\w-]{8,64}$/)) return undefined
  const { film, season, episode, household, attendees } = body
  return JSON.stringify([play, film, season, episode, household, attendees])
}

/** Who waits for a file that the debrid downloads, over all the requests of a play
 * (`preparation.ts`). */
const waiterOf = (body: Record<string, unknown>): Waiter => ({
  play: playedTitle(body),
  // A pick on a TV's page says that she pressed at every look, and `waiting` from
  // the second one on. Elsewhere that is said once, also after a wait.
  again:
    body.pressed === true && !(body.manual === true && body.waiting === true),
  asks: body.waits === true,
})

/** Whether she picked the quality in the player, as the client says. An older
 * one on a phone asks the same at a start and after "Até 4K" (#3359): above
 * 1080p it gets the order from before #3240, never her choice undone. */
function qualityPicked({
  pickedQuality,
  maxResolution,
  context,
}: {
  pickedQuality?: unknown
  maxResolution?: unknown
  context?: unknown
}) {
  if (typeof pickedQuality === 'boolean') return pickedQuality
  return (
    playbackContextOf(context)?.device === 'phone' &&
    !(validResolution(maxResolution) && maxResolution <= 1080)
  )
}

/** The device asks whether the Casa's debrid has ready a file it already gets
 * by its own peers (#3245): nothing else answers for that file. */
const asksReadyDebrid = (body: Record<string, unknown>) =>
  body.readyDebrid === true &&
  body.manual === true &&
  typeof body.expectedFile === 'string'

/** Whether she pressed Play for this request, or the file that press led to
 * (`SourceOptions.pressed`). A client from before the field says nothing, and a
 * play that starts by itself looks the same: then nobody pressed. */
function pressedOf({
  pressed,
}: Record<string, unknown>): true | string | undefined {
  if (pressed === true) return true
  return typeof pressed === 'string' && /^[a-f0-9]{64}$/.test(pressed)
    ? pressed
    : undefined
}

/** The height a play is limited to. The app says the one that played last when
 * she comes back to a title: with `pickedQuality: false` nobody picked it, and it
 * is only a hint (#4669). An app from before that field could pick one here. */
const heightOf = ({ resolution, pickedQuality }: Record<string, unknown>) =>
  pickedQuality === false && validResolution(resolution)
    ? { lastHeight: resolution }
    : { resolution }

function deliveryReceipt(
  request: PlaybackRequest,
  body: Record<string, unknown>,
  { choices, next }: { choices: Choice[]; next: number },
  url: string,
  service?: string,
) {
  const selected = choices.find((choice) => choice.next === next)
  if (!selected?.hash || !selected.addons) return undefined
  const { hash, index, addons, direct } = selected
  return deliveryFor(request, body).issue(
    { hash, index, addons, direct },
    direct ? 'link' : 'debrid',
    url,
    direct ? undefined : service,
  )
}

function deliveryFor(request: PlaybackRequest, body: Record<string, unknown>) {
  const mode =
    body.motor === true ? 'motor' : body.browser === true ? 'web' : 'app'
  const device = playbackContextOf(body.context)?.device ?? 'unknown'
  return deliveryHistory(
    request,
    capabilitiesOf(body.capabilities)?.cast ? 'cast' : `${mode}-${device}`,
  )
}

function sourceOptions(
  body: Record<string, unknown>,
  request?: PlaybackRequest,
) {
  const history =
    request && body.manual !== true ? deliveryFor(request, body) : undefined
  const { audio, maxResolution, exactQuality } = body
  return {
    preferredFile:
      body.manual !== true &&
      typeof body.preferredFile === 'string' &&
      /^[a-f0-9]{64}$/.test(body.preferredFile)
        ? body.preferredFile
        : undefined,
    pickedFile: body.pickedFile === true,
    handPicked: body.handPicked === true,
    requestedAudio:
      typeof body.requestedAudio === 'string' ? body.requestedAudio : undefined,
    onlyAudio: strings(body.acceptedAudio),
    verifyOriginal: originalOnly(body),
    inspectShared: inspectsShared(body),
    avoidAudio:
      typeof body.avoidAudio === 'string' ? body.avoidAudio : undefined,
    expectedFile:
      typeof body.expectedFile === 'string' ? body.expectedFile : undefined,
    refresh: body.refresh === true,
    preparingOnly: body.preparingOnly === true,
    step:
      body.step === true && strings(body.failedFiles) && body.manual !== true,
    links: strings(body.links)
      ? body.links.filter((id) => /^[a-f0-9]{64}$/.test(id))
      : undefined,
    blocked: strings(body.blocked) ? new Set(body.blocked) : undefined,
    manual: body.manual === true,
    othersLeft: body.othersLeft === true,
    onlyReady: body.onlyReady === true,
    pressed: pressedOf(body),
    anyReadyFirst: ![audio, body.requestedAudio].some(
      (said) => typeof said === 'string',
    ),
    failedFiles: strings(body.failedFiles)
      ? new Set(body.failedFiles.filter((id) => !isStandIn(id)))
      : undefined,
    ...heightOf(body),
    passed: strings(body.passed) ? new Set(body.passed) : undefined,
    play: playOf(body),
    startupMs:
      typeof body.startupMs === 'number' &&
      Number.isSafeInteger(body.startupMs) &&
      body.startupMs >= 0
        ? body.startupMs
        : undefined,
    readyDebrid: asksReadyDebrid(body),
    language:
      audio === 'original'
        ? originalOf(body)
        : (AUDIO_LANGUAGES.find((l) => l === audio) ?? 'pt-BR'),
    original: strings(body.originalAudio) ? body.originalAudio : undefined,
    cap: validResolution(maxResolution) ? maxResolution : undefined,
    device: playbackContextOf(body.context)?.device,
    outputResolution: validResolution(body.outputResolution)
      ? body.outputResolution
      : undefined,
    pickedQuality: qualityPicked(body),
    exactQuality: validResolution(exactQuality) ? exactQuality : undefined,
    anyAudio: body.anyAudio === true,
    marksAudio: body.marksAudio === true,
    nearestQuality: body.nearestQuality === true,
    browser: body.browser === true,
    remux: body.remux === true,
    motor: body.motor === true,
    ...torrentReach(devicePlays(body)),
    capabilities: capabilitiesOf(body.capabilities),
    observed: observedOf(body.observed),
    carried: carriedSize(body.networkSpeed, body.titleLength),
    unreliable: history?.unreliable,
    throughput: history?.measured() ? history.throughput : undefined,
    deliveryPath:
      body.deliveryPath === 'proxy' ? ('proxy' as const) : undefined,
    titleLength: positive(body.titleLength) ? body.titleLength : undefined,
    history: playbackHistory(body.context),
    converterFailed: converterFailedFile,
  }
}

/** What the asking device does with a torrent, as its client said once. */
type DevicePlays = {
  /** Its own torrent engine (the Android app): any torrent (`torrents`). */
  engine: boolean
  /** A browser whose WebRTC peers reach some torrents (`webTorrents`, #2573). */
  peers: boolean
  /** It takes a source independent of the Casa's debrid, playing it or
   * handing off what it cannot (`independent`, #2568). */
  independent: boolean
}

function devicePlays(body: Record<string, unknown>): DevicePlays {
  const engine = body.torrents === true
  return {
    engine,
    peers: body.webTorrents === true,
    independent: engine || body.independent === true,
  }
}

/** The ranking's view of a device's torrents: which it plays itself beside
 * the Casa's debrid (#2578), any torrent with its own engine, one its WebRTC peers
 * reach in a browser that plays torrents. */
function torrentReach(plays: DevicePlays) {
  return {
    torrents: plays.engine,
    webTorrents: plays.peers,
    independent: plays.engine
      ? (c: Stream) => !isUsenet(c)
      : plays.peers
        ? webReachable
        : undefined,
  }
}

/** Failures of the Casa's debrid account as a whole, not of one file. */
const DEBRID_WIDE = ['invalid_key', 'provider_denied', 'provider_unavailable']

/** The same title through a source independent of the Casa's debrid (#2568),
 * once the debrid refused the account as a whole: for a client that plays on
 * its own (`torrents`) or hands off what it cannot (`independent`). Older
 * clients keep the refusal. A file the debrid refused stays out, and who
 * watches is checked again before the answer. */
async function independentPlayback(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  viaDebrid: Response,
  {
    authorize,
    own,
    recovery,
  }: {
    authorize: () => Promise<Outcome<PlaybackCredential>>
    /** The debrid is the Casa's: a page says that it failed. */
    own: boolean
    recovery: PlaybackRecovery
  },
) {
  if (!devicePlays(body).independent || asksReadyDebrid(body)) return null
  const error = viaDebrid.headers.get('X-Finder-Error')
  if (viaDebrid.status !== 502 || !error || !DEBRID_WIDE.includes(error))
    return null
  const access = await allowedPlayback(engine, request, authorize)
  if (access instanceof Response) return access
  const blocked = [
    ...(strings(body.blocked) ? body.blocked : []),
    ...[...recovery.failures].flatMap(([file, why]) =>
      why === 'preparing' ? [] : [file],
    ),
  ]
  return torrentPlayback(
    engine,
    request,
    { ...body, blocked },
    recovery,
    own ? error : undefined,
  )
}

/** How many files are left to try, said only to who tries them step by step or
 * may be answered more. */
const filesToTry = (
  options: { step?: unknown },
  { more, toCome }: { more?: boolean; toCome?: number },
  left: Stream[],
) => (options.step || more ? remainingFiles(left, toCome) : undefined)

type TorrentSources = Extract<
  Awaited<ReturnType<typeof torrentSources>>,
  { choices: unknown }
>

/** What one listing gives a Casa without Real-Debrid: an answer, or the
 * torrents that a browser can hand to the app, or nothing. */
async function torrentAttempt(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  options: ReturnType<typeof sourceOptions>,
  title: string,
  found: TorrentSources,
  debrid?: string,
): Promise<{ answer?: Response; handoff?: Response }> {
  const choicesOf = (list: TorrentSources) =>
    list.choices
      .filter((c) => !options.blocked?.has(playbackFile(c)))
      .map((c) => (isDirect(c) ? c : { ...c, route: 'torrent' as const }))
  const choices = choicesOf(found)
  if (listing(body)) {
    const list = playbackOptions(choices, request.household, body, undefined)
    return { answer: response(list) }
  }
  const own = choices.filter((c) => mayOpen(c, options))
  if (!own.length) return {}
  const eligible = (files: typeof own, minimum = 0) => {
    const allowed = lastHeightFirst(
      files.filter(
        (c) =>
          (c.resolution ?? 0) >= minimum &&
          playsAlone(c, options) &&
          compatibleTorrent(c, request, options),
      ),
      options,
    )
    preferLastFile(allowed, options)
    return allowed
  }
  let current = found
  const listed = new Set(choices.map(playbackFile))
  async function more(
    recover: NonNullable<TorrentSources['recover']>,
    cold: boolean,
  ) {
    const next = await recover(cold ? undefined : 'refill')
    if (next.error !== undefined) {
      console.warn('Finder resolver preparation discovery', next.error)
      return undefined
    }
    current = next
    const fresh = choicesOf(next).filter(
      (file) => !listed.has(playbackFile(file)),
    )
    for (const file of fresh) listed.add(playbackFile(file))
    choices.push(...fresh)
    const available = fresh.filter((file) => mayOpen(file, options))
    own.push(...available)
    return eligible(available, 0)
  }
  const { selected, linked, rejectedFiles, left } = await directOrPeerFile(
    eligible(own, found.minimum),
    options,
    {
      opensAt: found.opensAt ?? 0,
      // Nobody began the other numbering while this one still answers.
      more: (cold) =>
        current.recover && cold !== Boolean(current.more)
          ? more(current.recover, cold)
          : undefined,
    },
  )
  const step = {
    remaining: filesToTry(options, current, options.step ? left : own),
    more: current.more,
    rejectedFiles,
  }
  if (linked) {
    const link = { ...linked, ...step, choices }
    return { answer: await linkAnswer(engine, request, body, link, title) }
  }
  if (selected) {
    const torrent = { selected, options, choices, title, step }
    return { answer: await torrentAnswer(engine, request, body, torrent) }
  }
  const torrents = own.filter((c) => !isDirect(c))
  return options.torrents || !torrents.length
    ? {}
    : { handoff: torrentList(torrents, options, debrid) }
}

/** A Casa without Real-Debrid. A device with its own torrent engine (it says
 * `torrents`) gets the torrent to play, with the trackers that spare it the
 * DHT wait; a browser that plays torrents itself (`webTorrents`, #2573) gets
 * one with a secure WebSocket tracker, which reaches its WebRTC peers; any
 * other, or that browser once none is left, gets the ranked torrents for
 * "Trocar fonte" and the hand-off to the app. */
async function torrentPlayback(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  { signal, recordings }: Pick<PlaybackRecovery, 'signal' | 'recordings'>,
  debrid?: string,
) {
  const title = await addonTitle(engine, request, body)
  if (!title) return invalid()
  const options = { ...sourceOptions(body, request), recordings, signal }
  const sources = await torrentSources(
    request,
    options,
    undefined,
    listing(body),
  )
  if (sources.error !== undefined) return addonFailure(sources.error)
  const attempt = (found: Parameters<typeof torrentAttempt>[5]) =>
    torrentAttempt(engine, request, body, options, title, found, debrid)
  // A browser can hand torrents to the app if neither numbering plays here.
  let current = sources
  let handoff: Response | undefined
  while (true) {
    const result = await attempt(current)
    if (result.answer) return result.answer
    handoff ??= result.handoff
    if (!current.recover)
      return handoff ?? response({ error: 'no_source' }, 404)
    const next = await current.recover()
    if (next.error !== undefined) {
      if (!handoff) return addonFailure(next.error)
      console.warn('Finder resolver alternate discovery', next.error)
      return handoff
    }
    current = next
  }
}

/** Whether the device plays the file with no debrid: a link (#3602), or a
 * torrent its own engine or its WebRTC peers reach. */
const playsAlone = (
  c: Stream,
  { torrents, webTorrents }: ReturnType<typeof sourceOptions>,
) => isDirect(c) || torrents || (webTorrents && webReachable(c))

function torrentDetails(
  selected: Stream & { next: number },
  options: ReturnType<typeof sourceOptions>,
  title?: string,
) {
  return {
    fileId: options.failedFiles && playbackFile(selected),
    torrent: options.torrents
      ? {
          infoHash: selected.hash,
          fileIdx: selected.index,
          trackers: selected.trackers ?? [],
        }
      : browserTorrent(selected),
    // A page reads what the browser does not open (#2764).
    remux:
      (options.browser || options.motor) &&
      !playsAsItIs(selected, options.capabilities)
        ? true
        : undefined,
    next: selected.next,
    audio: audioOf(selected),
    title,
  }
}

const browserTorrent = (c: Pick<Stream, 'hash'> & Partial<Stream>) => ({
  infoHash: c.hash,
  fileIdx: c.index,
  webTrackers: c.webTrackers ?? [],
  webSeeds: c.webSeeds ?? [],
  // The page joins the Finder's own tracker with it (#2574).
  signal: processSignaling().grant(c.hash),
})

/** How many torrents a browser tries at once, the chosen one included
 * (#2738). Each opens some fifteen WebRTC connections: a page four to six
 * times slower than a desktop stays fluid with eight and stutters with
 * twelve. */
const BROWSER_TORRENTS = 8

/** The torrents a browser tries beside the chosen one (#2738), best first,
 * for one nobody shares not to hold back the others. Never one ranked behind
 * a link that plays at once. */
function besideTorrents(
  selected: Stream & { next: number },
  choices: Choice[],
  request: PlaybackRequest,
  body: Record<string, unknown>,
) {
  if (body.check !== true || body.webTorrents !== true || body.manual === true)
    return undefined
  const options = sourceOptions(body)
  const place = choices.findIndex((c) => c.next === selected.next)
  const later = choices.slice(place + 1).filter((c) => !refusedFile(c, options))
  const link = later.findIndex((c) => c.route !== 'torrent')
  const torrents = later
    .slice(0, link < 0 ? undefined : link)
    .filter((c): c is Stream & Choice => Boolean(c.hash))
    .filter((c) => webReachable(c) && compatibleTorrent(c, request, options))
    // A lower quality does not race the one she picked (#3652).
    .filter(
      (c) =>
        options.exactQuality === undefined ||
        c.resolution === selected.resolution,
    )
  // One torrent holds several files: it is opened once.
  const first = new Map([[selected.hash, selected]])
  for (const c of torrents) if (!first.has(c.hash)) first.set(c.hash, c)
  const beside = [...first.values()].slice(1, BROWSER_TORRENTS)
  if (beside.length)
    return beside.map((c) => ({
      next: c.next,
      fileId: playbackFile(c),
      torrent: browserTorrent(c),
    }))
}

/** A file that failed for the device, or that it may not play. */
function refusedFile(
  { hash, index }: Choice,
  { failedFiles, blocked }: ReturnType<typeof sourceOptions>,
) {
  if (!hash) return false
  const file = playbackFile({ hash, index })
  return failedFiles?.has(file) || blocked?.has(file)
}

/** A torrent a browser's WebRTC peers reach: one its listing names a
 * secure WebSocket tracker for, or one other Finder pages hold now, found
 * through the Finder's own tracker (#2574). */
const webReachable = (c: Stream) =>
  Boolean(c.webTrackers?.length) || processSignaling().peers(c.hash) > 0

/** The device plays any torrent of the Casa's addons: no key, no service. */
const torrentCredential = { service: 'torrent', key: '', plays: true }

/** Why a browser does not play the torrent (#2639): it plays no torrent,
 * no peer of it reaches the browser, the browser does not open its format,
 * or it already failed there. */
function browserReason(
  c: Stream,
  options: ReturnType<typeof sourceOptions>,
): TorrentReason | undefined {
  if (!options.webTorrents) return 'browser'
  if (!webReachable(c)) return 'peers'
  if (!browserOpens(c, options.capabilities)) return 'format'
  if (options.failedFiles?.has(playbackFile(c))) return 'failed'
}

const publicName = ({ privateNames }: Partial<Stream>, name?: string) =>
  name && privateNames?.has(name) ? undefined : name

function torrentList(
  choices: (Stream & { next: number })[],
  options: ReturnType<typeof sourceOptions>,
  debrid?: string,
) {
  const torrents = choices.map((c) => ({
    next: c.next,
    magnet: magnet(c),
    resolution: c.resolution,
    audio: audioOf(c),
    filename: publicName(c, c.filename),
    // Only a browser shows it; an older client gets the list as it was.
    reason: options.browser ? browserReason(c, options) : undefined,
  }))
  const language = options.browser ? spokenIn(choices, options) : undefined
  return response({ error: 'torrent_only', debrid, language, torrents }, 422)
}

/** The language the browser asked for, when torrents speak it and none of
 * them reaches it (no WebRTC, or no peer): the page names it (#2638). */
function spokenIn(
  choices: readonly Stream[],
  options: ReturnType<typeof sourceOptions>,
) {
  const wanted = [options.requestedAudio ?? options.language].flat()
  const speaking = choices.filter((c) => spoken(c, wanted))
  const unreachable = (c: Stream) =>
    ['browser', 'peers'].includes(browserReason(c, options) ?? '')
  return speaking.length && speaking.every(unreachable)
    ? wanted.find((l) => speaking.some((c) => spoken(c, [l])))
    : undefined
}
const spoken = (c: Stream, wanted: readonly string[]) =>
  audioOf(c).some((tag) =>
    wanted.some((l) => languageBase(tag) === languageBase(l)),
  )
const magnet = ({ hash, trackers = [] }: Stream) =>
  'magnet:?xt=urn:btih:' +
  hash +
  trackers.map((t) => '&tr=' + encodeURIComponent(t)).join('')

function authorizedSource(
  source: PlaybackSource,
  credential: PlaybackCredential,
) {
  if (source.service === undefined) {
    const url = directLink(source.url, credential?.key)
    return url ? { url } : null
  }
  if (
    source.service === 'premiumize' &&
    source.verifiedCrossNetwork === true &&
    credential?.service === 'premiumize'
  )
    return providerFile(source, credential.key)
  return null
}

const sameService = (
  credential: { service: string; key: string } | null,
  key: string,
) => credential?.service === 'premiumize' && credential.key === key

type PlaybackRequest = NonNullable<ReturnType<typeof playbackRequest>> & {
  catalogEpisode?: Media['catalogEpisode']
  /** The Conta or the Casa whose browser asks; none for a device. */
  viewer?: string
  deviceViewer?: (path: string) => string
  [playbackAccount]?: string
}

/** Who plays, and the network the player is on now (#3620). */
type PlayedFrom = { player: string; network: string }

const playedFrom = (player: string, asking: Request): PlayedFrom => ({
  player,
  network: clientNetworkHash(asking),
})

const titleOf = ({ film, season, episode }: Record<string, unknown>) =>
  JSON.stringify([film, season, episode])

/** What the player plays, by which a place it saves is of the same play. */
const playId = ({ player }: PlayedFrom, body: Record<string, unknown>) =>
  JSON.stringify([player, titleOf(body)])

/** A device's name here, whatever profiles its token opens. */
const devicePlayer = (token: string) =>
  'device:' +
  createHash('sha256').update(token.split('.', 2).join('.')).digest('hex')

/** Where a page reads a debrid's link that no page may read. One that the
 * debrid converts goes there once the converter gave nothing (#3620). */
const debridPath = (
  request: PlaybackRequest,
  body: Record<string, unknown>,
  client: DebridClient,
  { url, download }: { url: string | null; download?: string },
) =>
  url && (!client.converted || (body.browser === true && download))
    ? videoPath(request, body, {
        url,
        source: client.service,
        account: watchedAccount(client),
      })
    : undefined

/** Whose browser asks: the Casa's Acesso compartilhado, or an Owner. */
function viewerOf(token: string | BrowserAccess | null, owner?: Owner) {
  if (typeof token === 'string') return undefined
  if (token) return householdViewer(token.household)
  return owner && personViewer(owner.person)
}

/** The device, or whose browser. Nobody else plays. */
const playerOf = (token: string | BrowserAccess | null, owner?: Owner) =>
  typeof token === 'string'
    ? devicePlayer(token)
    : (viewerOf(token, owner) ?? 'nobody')

/** Where a page reads the file when its host lets no page do it (#3619);
 * undefined for a device. */
const videoPath = (
  { viewer }: PlaybackRequest,
  { browser, motor }: Record<string, unknown>,
  target: Omit<Parameters<typeof issueVideo>[0], 'viewer'>,
) =>
  viewer !== undefined && (browser === true || motor === true)
    ? issueVideo({ ...target, viewer })
    : undefined

/** The Episódios of a show in watching order, with the days they aired: the
 * placeholders of seasons to come too, since one may be what plays (#4950). */
async function datedEpisodes(
  engine: Engine,
  film: string,
  season: number,
  people: readonly string[],
) {
  // For the next screen: playback waits for no name (#3790).
  void engine.run(nameEpisodes(film, { first: season })).then((named) => {
    if (named.exitCode !== 0)
      console.error(`engine: episode names: ${named.output.error.code}`)
  })
  const result = await engine.run(
    showEpisodes({
      show: film,
      viewer: { attendees: people },
      airDates: true,
      whole: true,
    }),
  )
  if (result.exitCode === 0) return result.output.episodes
  console.error(`engine: next episode: ${result.output.error.code}`)
  return undefined
}

async function playbackEpisodes(
  engine: Engine,
  request: PlaybackRequest,
  credential: PlaybackCredential,
) {
  const { film, household, season, episode } = request
  if (!positive(season) || !positive(episode)) return {}
  const all = await datedEpisodes(engine, film, season, request.attendees)
  if (!all) return {}
  const episodes = all.filter(
    (e) => !e.placeholder || (e.season === season && e.number === episode),
  )
  const available = episodeAvailability()
  return playerEpisodes(episodes, season, episode, (s, n) =>
    available(household, film, s, n, credential),
  )
}

/** A split or joined episode cannot safely inherit another cut's times. */
async function animeTimes(
  engine: Engine,
  { film, season, episode }: PlaybackRequest,
) {
  if (!hasAniSkip() || !positive(season) || !positive(episode)) return
  const result = await engine.run(
    outsideOfEpisode(film, { season, number: episode }),
  )
  if (result.exitCode !== 0) {
    console.error('engine: anime episode: ' + result.output.error.code)
    return
  }
  const sites = result.output
    .flatMap((entry) => entry.sites)
    .filter((site) => site.site === 'mal')
  const site = sites[0]
  const range = site?.ranges[0]
  if (
    sites.length === 1 &&
    site &&
    site.ranges.length === 1 &&
    range &&
    range.first === range.last &&
    range.from === range.to
  )
    return aniSkipTimes(site.id, range.first)
}

/** Whether the play asks for any file of the title. One that goes on from a
 * file, or wants a given one, had something to play. */
const asksForAny = (body: Record<string, unknown>) =>
  !body.from &&
  body.manual !== true &&
  // The height that played last is only a hint, and nobody asked for it (#4669).
  heightOf(body).resolution === undefined &&
  body.expectedFile === undefined &&
  !listing(body) &&
  !asksReadyDebrid(body) &&
  ![body.failedFiles, body.blocked].some((ids) => strings(ids) && ids.length)

/** The seasons of `unlistedSeasons`; none when that read failed. */
async function unlistedOf(engine: Engine, film: string) {
  const unlisted = await engine.run(unlistedSeasons(film))
  if (unlisted.exitCode === 0) return new Set(unlisted.output)
  console.error(`engine: unlisted seasons: ${unlisted.output.error.code}`)
  return new Set<number>()
}

/** Whether a play that failed had any file of the title. One that was only slow, or
 * passed over for want of a list, is one too (#4669). */
async function foundAny(answer: Response) {
  const { error, tried, failures } = (await answer.clone().json()) as {
    error?: string
    tried?: number
    failures?: object
  }
  return (
    error !== 'no_source' || !!tried || !!Object.keys(failures ?? {}).length
  )
}

/** What to say of an Episódio with no source that has not aired (#4920). */
async function unairedEpisode(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  credential: PlaybackCredential,
  answer: Response,
) {
  const { film, household, season, episode } = request
  if (answer.status !== 404 || !asksForAny(body)) return undefined
  if (!positive(season) || !positive(episode)) return undefined
  if (await foundAny(answer)) return undefined
  const episodes = await datedEpisodes(engine, film, season, request.attendees)
  if (!episodes) return undefined
  const missing = await unlistedOf(engine, film)
  const available = episodeAvailability()
  // This play was let search, by torrents too: any other may.
  const may = (s: number, n: number) =>
    dynamicSources() || available(household, film, s, n, credential)
  return notAired(
    episodes.map((e) => ({ ...e, unlisted: missing.has(e.season ?? 0) })),
    season,
    episode,
    may,
  )
}

/** Older clients read only the error. */
const withNotAired = (answer: Response, said?: NotAired) =>
  said ? response({ error: 'no_source', notAired: said }, 404) : answer

/** For a device that asked (`successor`): playable episodes and the
 * current episode's markers for its skip buttons (#1946). */
async function episodeExtras(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  credential: PlaybackCredential,
) {
  if (body.successor !== true) return {}
  const { film: show, season, episode } = request
  const [episodes, markers, aniSkip] = await Promise.all([
    playbackEpisodes(engine, request, credential),
    typeof season === 'number' && typeof episode === 'number'
      ? episodeMarkers({ show, season, episode })
      : undefined,
    animeTimes(engine, request),
  ])
  return { ...episodes, markers: aniSkip ? { ...markers, aniSkip } : markers }
}

type SourceMarkers = EpisodeMarkers & { aniSkip?: unknown }

/** The sources' markers with the Impressão's under a name of its own, which a
 * client asks last. The installed app (#4225) reads only the top level: with
 * no marker of IntroDB's there, the Impressão's go there too. */
function withFingerprint(
  markers: SourceMarkers | undefined,
  fingerprint: EpisodeMarkers | undefined,
) {
  if (!markers) return fingerprint
  const introDb = markers.recap ?? markers.intro ?? markers.credits
  return { ...(!introDb && fingerprint), ...markers, fingerprint }
}

/** Without IntroDB's markers, an episode's source names its file
 * (`audioFile`), for the device to upload the Impressão do áudio of it
 * (#1947), and brings the markers the season's fingerprints show. */
function audioExtras<T extends { markers?: SourceMarkers | undefined }>(
  extras: T,
  request: PlaybackRequest,
  key: string | undefined,
) {
  if (
    typeof request.season !== 'number' ||
    typeof request.episode !== 'number' ||
    !key
  )
    return extras
  const fingerprint = audioMarkers(key)
  return {
    ...extras,
    audioFile: key,
    markers: withFingerprint(extras.markers, fingerprint),
  }
}

async function receiverTitle(
  engine: Engine,
  token: string | BrowserAccess | null,
  { household, attendees, season }: PlaybackRequest,
  options: PlaybackSource[],
) {
  if (typeof token !== 'string' || season !== undefined) return
  const available = availableTitles(household, options)
  const catalog = await engine.run(
    castTitles(household, attendees, token, available),
    { reader: attendees[0] },
  )
  if (catalog.exitCode !== 0) return playbackDenied(catalog.output.error)
  return catalog.output[0] && titleLine(catalog.output[0])
}

/** The Casa's credential for who watches, refused as before, and refused
 * when a child among them may not see the title (#1957). */
async function allowedPlayback(
  engine: Engine,
  { attendees, film }: PlaybackRequest,
  authorize: () => Promise<Outcome<PlaybackCredential>>,
) {
  const access = await authorize()
  if (access.exitCode !== 0) return playbackDenied(access.output.error)
  const allowed = await engine.run(childMayPlay(attendees, film))
  if (allowed.exitCode !== 0) return result(allowed)
  return allowed.output ? access : response({ error: 'age_rating' }, 403)
}

async function resolvePlayback(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  owner: Owner | undefined,
  asking: Request,
) {
  return resolved(engine, token, body, owner, {
    signal: asking.signal,
    from: playedFrom(playerOf(token, owner), asking),
  })
}

/** 409: the debrid prepares the file, and the TV asks for it again and again.
 * The answer that ends the wait is the one that counts, and a service that
 * fails meanwhile does not (#4669). */
function endsResume(
  resume: ResumeCount | undefined,
  body: Record<string, unknown>,
  { status }: Response,
) {
  const waits = status === 409 || (body.waiting === true && status >= 500)
  if (!waits) resume?.keep(status === 200)
}

async function resolved(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  owner: Owner | undefined,
  by: Pick<PlaybackRecovery, 'signal' | 'from' | 'ahead'>,
) {
  const failures = new Map<string, string>()
  const resume = resumeCount(body)
  let answer = await sourceAnswer(
    engine,
    token,
    body,
    {
      ...by,
      failures,
      preparation: {},
      waiter: waiterOf(body),
      resume,
      // What a search ahead spends or passes over is not taken from the play.
      ...(by.ahead ? { lists: listTime() } : listsOf(playedTitle(body), body)),
    },
    owner,
  )
  if (by.ahead) by.ahead.resumes = () => resume?.keep(true)
  else if (!by.signal?.aborted) endsResume(resume, body, answer)
  // A concurrent read may have ruled out a file even when its peer
  // ends the request with a service error. Keep it out of explicit retries.
  if (failures.size) {
    const data = (await answer.json()) as Record<string, unknown>
    answer = Response.json(
      { ...data, failures: Object.fromEntries(failures) },
      { status: answer.status, headers: answer.headers },
    )
  }
  return body.details === true && answer.status === 200
    ? withFilm(engine, body, answer, owner)
    : answer
}

/** Resolves for a Chromecast that still starts (#4334), as `resolvePlayback`
 * will for the same request. Null when it found no file to play: the receiver's
 * own request then says why. Whoever takes it is asked again whether she may
 * play, through the same keys, and only then it counts as a play. */
async function resolveAhead(
  body: Record<string, unknown>,
  owner: Owner,
  over: AbortSignal,
) {
  const engine = appEngine()
  const stop = new AbortController()
  const signal = AbortSignal.any([over, stop.signal])
  const ahead: NonNullable<PlaybackRecovery['ahead']> = {
    uses: [],
    giveUp(why) {
      // It says nothing of its own once it was stopped.
      if (stop.signal.aborted) return
      console.log(`Cast ahead: left to the receiver, ${why}`)
      stop.abort()
    },
  }
  const may = () => authorizedPlay(engine, null, body, owner)
  const player = playerOf(null, owner)
  const before = await may()
  if (before instanceof Response) return null
  const from = { player, network: '' }
  const by = { signal, from, ahead }
  const answer = await resolved(engine, null, body, owner, by)
  if (answer.status !== 200 || signal.aborted) return null
  return {
    async take(asking: Request) {
      const now = await may()
      if (
        ahead.stands?.() === false ||
        now instanceof Response ||
        !isDeepStrictEqual(now.access.output, before.access.output)
      )
        return null
      if (!(await takeUses(ahead))) return null
      await ahead.plays?.(playedFrom(player, asking))
      ahead.resumes?.()
      return answer
    },
  }
}

/** The film beside the source, once the playback was allowed, for the
 * Android player's pause screen and Detalhes (#2057): read for the signed-in chooser
 * among the viewers, else the Catálogo's part alone. An episode has none. */
async function withFilm(
  engine: Engine,
  body: Record<string, unknown>,
  answer: Response,
  owner?: Owner,
) {
  const request = playbackRequest(body)
  if (!answer.ok || !request || request.season !== undefined) return answer
  const { chooser } = body
  const viewer =
    owner && chooser === owner.person && request.attendees.includes(chooser)
      ? chooser
      : undefined
  const page = await engine.run(
    filmPage({ id: request.film, viewer }),
    viewer ? { owner: viewer } : undefined,
  )
  if (page.exitCode !== 0) return answer
  const found = (await answer.json()) as Record<string, unknown>
  return response({ ...found, details: playerFilm(page.output) })
}

function converterClients(
  options: ReturnType<typeof sourceOptions>,
  { own, fallback }: OpenDebrids,
) {
  return [...own, ...(fallback ? [fallback] : [])]
    .map(({ client }) => client)
    .filter((client) =>
      usesConverter(options, { converts: client.converted !== undefined }),
    )
}

/** Whether the files are ranked for a converter that is down (#4917): only for
 * a device that would use it. Her own pick waits for no check. */
async function withoutConverter(
  body: Record<string, unknown>,
  debrids: OpenDebrids,
) {
  const options = sourceOptions(body)
  const clients = converterClients(options, debrids)
  if (!clients.length) return false
  if (options.manual) return converterKnownDown()
  // Cast prefers direct media either way. Let the check inform later failures.
  if (options.capabilities?.cast) {
    void converterIsDown(clients)
    return converterKnownDown()
  }
  return timed('converter-check', () => converterIsDown(clients))
}

/** The debrids of the Casa, or the Chave do Finder once every key of the Casa
 * fails (#3451), or an independent source once it refuses too (#2568). */
async function debridPlayback(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  { own, fallback }: OpenDebrids,
  authorize: () => Promise<Outcome<PlaybackCredential>>,
  recovery: PlaybackRecovery,
) {
  const converterDown = await withoutConverter(body, { own, fallback })
  // It may be found down before the receiver asks (#4917).
  if (recovery.ahead)
    recovery.ahead.stands = () => converterDown || !converterKnownDown()
  const other = asksReadyDebrid(body) ? undefined : fallback
  const { answer, keys } = await throughKeys(own, other, async (some) => {
    // What another key said of a file is not said of this one.
    const failures = new Map<string, string>()
    const tried = await addonPlayback(engine, request, body, some, authorize, {
      ...recovery,
      failures,
      converterDown,
    })
    return tried instanceof Response
      ? { answer: { viaDebrid: tried, failures } }
      : {
          answer: { viaDebrid: tried.answer, failures },
          failure: tried.failure,
        }
  })
  const { viaDebrid, failures } = answer
  for (const [file, why] of failures) recovery.failures.set(file, why)
  return (
    (await independentPlayback(engine, request, body, viaDebrid, {
      authorize,
      own: !keys[0]?.client.cachedOnly,
      recovery,
    })) ?? viaDebrid
  )
}

function openDebridOf(credential?: PlaybackKey): OpenDebrid | undefined {
  if (!credential?.plays) return undefined
  const client = debridClient(credential)
  const { key, reference } = credential
  return client && { client, key, reference }
}

/** The debrids the Casa plays through, when it has one that plays. */
function openDebridsOf(
  credential: PlaybackCredential,
): OpenDebrids | undefined {
  if (!credential) return undefined
  const own = [credential, ...(credential.others ?? [])].flatMap(
    (key) => openDebridOf(key) ?? [],
  )
  return own.length
    ? { own, fallback: openDebridOf(credential.fallback) }
    : undefined
}

/** A page that starts from a link it kept (#2889) plays while it asks: the key
 * of that link, `keptRef`, counts as playing at once, whatever the answer
 * opens (#3620). */
function keptPlays(
  { own, fallback }: OpenDebrids,
  body: Record<string, unknown>,
  from: PlayedFrom,
) {
  const { keptRef } = body
  if (typeof keptRef !== 'string' || listing(body)) return
  const kept = [...own, fallback].find((one) => one?.reference === keptRef)
  if (kept) playStarts(playId(from, body), kept.client, from.network)
}

/** A source from the Casa's addons, each part of the search timed (#3236). */
function dynamicPlayback(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
  credential: PlaybackCredential,
  authorize: () => Promise<Outcome<PlaybackCredential>>,
  recovery: PlaybackRecovery,
) {
  const openDebrids = openDebridsOf(credential)
  if (openDebrids) keptPlays(openDebrids, body, recovery.from)
  const route = openDebrids ? 'debrid' : 'torrent'
  let unaired: NotAired | undefined
  return timeResolver(
    body,
    listing(body) ? 'list' : route,
    recovery.signal,
    async () => {
      const answer = await (openDebrids
        ? debridPlayback(
            engine,
            request,
            body,
            openDebrids,
            authorize,
            recovery,
          )
        : torrentPlayback(engine, request, body, recovery))
      unaired = await unairedEpisode(engine, request, body, credential, answer)
      return withNotAired(answer, unaired)
    },
    // There was nothing to find: the search did not fail.
    (answer) => answer.status === 200 || unaired !== undefined,
  )
}

/** What `asked` plays and the credential for it, once whoever watches may. */
async function authorizedPlay(
  engine: Engine,
  token: string | BrowserAccess | null,
  asked: Record<string, unknown>,
  owner?: Owner & Pick<Media, typeof playbackAccount>,
) {
  const request = playbackRequest(asked)
  if (!request) return invalid()
  const session = typeof asked.session === 'string' ? asked.session : undefined
  const { household, attendees } = request
  // Resolving asks the Termos de reprodução too (#2611); listing does not.
  const authorizePlayback = () =>
    engine.run(
      playCredential(household, attendees, token, session),
      owner ? { owner: owner.person } : undefined,
    )
  const access = await allowedPlayback(engine, request, authorizePlayback)
  if (access instanceof Response) return access
  const viewer = viewerOf(token, owner)
  const deviceViewer =
    typeof token === 'string'
      ? deviceVideoViewer(token.split('.', 2).join('.'))
      : undefined
  return {
    request: {
      ...request,
      viewer,
      deviceViewer,
      [playbackAccount]:
        token === null && allowsPersonalSources(asked.capabilities)
          ? owner?.[playbackAccount]
          : undefined,
    },
    access,
    authorizePlayback,
  }
}

/** A Conferência do arquivo (#3316): the website asks which file plays by
 * itself in the wanted language, and files nobody knows yet are looked at. A
 * device asks which one its next play may begin with (#5015), and closes the
 * request when the page is left. */
async function checkPlayback(
  engine: Engine,
  token: string | BrowserAccess | null,
  asked: Record<string, unknown>,
  owner: Owner | undefined,
  { signal }: Request,
) {
  const play = await authorizedPlay(engine, token, asked, owner)
  if (play instanceof Response) return play
  const { request, access, authorizePlayback } = play
  if (!(await addonTitle(engine, request, asked))) return invalid()
  const openDebrids = openDebridsOf(access.output)
  if (!dynamicSources() || !openDebrids) return response({})
  const known = await withOriginals(engine, request, asked)
  // With "Só estes" the file to find is in her first language (#3937).
  const [first] = acceptedAudio(known) ?? []
  const body = first ? { ...known, requestedAudio: first } : known
  const { own, fallback } = openDebrids
  const converterDown = await withoutConverter(body, openDebrids)
  const counter = checkCounter(engine, request.household)
  // The Chave do Finder goes on with what the Casa's keys left of them.
  const limits = checkLimits()
  const check = async (keys: readonly OpenDebrid[]): Promise<KeyAnswer> => {
    const found = await checkTracks(
      request,
      keys.map(({ client }) => client),
      {
        ...sourceOptions(body),
        converterDown,
        signal,
        limits,
        lookAhead: typeof token === 'string',
        looks: counter.looks,
      },
      addonAuthorization(authorizePlayback, keys),
    )
    if (found instanceof Response) return { answer: found }
    const { error, failure } = found
    return error === undefined
      ? { answer: response(found) }
      : { answer: addonFailure(error), failure }
  }
  const { answer } = await throughKeys(own, fallback, check)
  await counter.counted()
  return answer
}

async function sourceAnswer(
  engine: Engine,
  token: string | BrowserAccess | null,
  asked: Record<string, unknown>,
  recovery: PlaybackRecovery,
  owner?: Owner,
) {
  const allowed = await authorizedPlay(engine, token, asked, owner)
  if (allowed instanceof Response) return allowed
  const { request, access, authorizePlayback } = allowed
  if (asked.navigationOnly === true)
    return response(await playbackEpisodes(engine, request, access.output))
  const body = await withOriginals(engine, request, asked)
  if (dynamicSources()) {
    const title = asked.manual === true ? undefined : playedTitle(asked)
    const over = title === undefined ? [] : passedOver(title)
    const recordings = new Set<string>()
    const play = (asking: Record<string, unknown>) =>
      dynamicPlayback(
        engine,
        request,
        // One request gives each file its time once, in however many turns.
        { ...asking, passed: [...stalledIn(recovery.failures), ...over] },
        access.output,
        authorizePlayback,
        { ...recovery, recordings },
      )
    const options = sourceOptions(body)
    const diagnosis = () => {
      const debrids = openDebridsOf(access.output)
      if (debrids && converterClients(options, debrids).length)
        return converterDiagnosis()
      return undefined
    }
    const answer = await throughAccepted(
      body,
      options.capabilities,
      play,
      diagnosis,
    )
    const result = await withRecordings(body, answer, recordings, play)
    return withCastDiagnosis(result, options.capabilities, diagnosis)
  }
  const options = playbackSources(request, request.quality)
  if (!options) return response({ error: 'unavailable' }, 503)
  const answer = await curatedPlayback(
    engine,
    token,
    body,
    request,
    options,
    access.output,
    authorizePlayback,
    recovery,
  )
  return withNotAired(
    answer,
    await unairedEpisode(engine, request, body, access.output, answer),
  )
}
/** The title's original languages, for any play: only one that asks for the
 * original is ordered by them, and the card of a Fonte says "Dublado" by them
 * (#3645). Includes cached series metadata when the catalog has no language. */
async function originals(engine: Engine, body: Record<string, unknown>) {
  if (typeof body.film !== 'string') return {}
  const read = await engine.run(playedLanguages(body.film))
  const { languages = [], guessed } = valueOrCode('playedLanguages', read) ?? {}
  if (guessed) return { guessed: languages }
  return { known: languages.length ? languages : undefined }
}
/** How long the title lasts, in ms, for a device that says how much its network
 * brings (#5448) or what a particular file delivered (#5602). */
async function lengthFor(
  engine: Engine,
  request: PlaybackRequest,
  body: Record<string, unknown>,
) {
  const { film, season, episode } = request
  const { networkSpeed, observed } = body
  if (networkSpeed === undefined && !deliveryFor(request, body).measured()) {
    const samples = observedOf(observed)
    if (
      !samples ||
      ![...samples.values()].some((s) => s.peers === undefined && s.throughput)
    )
      return undefined
  }
  const of =
    positive(season) && positive(episode) ? { film, season, episode } : { film }
  const read = await engine.run(titleLength(of))
  return valueOrCode('titleLength', read)
}
/** `asked` with them, and with how long it lasts. "Só estes" looks for one after
 * the other, so there the one that most files have goes first (#5244). Any other
 * play looks for all of them at once, and its answer orders them. */
async function withOriginals(
  engine: Engine,
  request: PlaybackRequest,
  asked: Record<string, unknown>,
) {
  const [{ known, guessed }, length] = await Promise.all([
    originals(engine, asked),
    lengthFor(engine, request, asked),
  ])
  const body = {
    ...asked,
    originalAudio: known,
    guessedOriginal: guessed,
    titleLength: length,
  }
  const looksForEach =
    dynamicSources() &&
    typeof asked.requestedAudio !== 'string' &&
    strings(asked.acceptedAudio) &&
    asked.acceptedAudio.includes('original') &&
    acceptedAudio(body) !== undefined
  if (!known || !looksForEach) return body
  const order = await originalOrderOf(request, known, playedTitle(asked))
  return { ...body, originalAudio: order }
}
/** The playing file's release name (#2640), as the resolver listed it: none,
 * or a name cut to 300 characters; anything else is refused. */
function releaseOf(value: unknown): { release?: string } | null {
  if (value === undefined || value === '') return {}
  return typeof value === 'string' ? { release: value.slice(0, 300) } : null
}

/** The file the device plays, by the hash it read from the bytes, when it
 * could, and the language the subtitles are wanted in. */
function subtitleQuery(body: Record<string, unknown>, film: string) {
  const { season, episode, hash, size, language } = body
  const named = releaseOf(body.release)
  if (castCode(body) === undefined || !named) return null
  if (hash !== undefined && !validId(hash, /^[0-9a-f]{16}$/)) return null
  if (size !== undefined && !positive(size)) return null
  const wanted = AUDIO_LANGUAGES.find((l) => l === language)
  if (!wanted) return null
  const title = {
    imdb: film,
    season: season as number,
    episode: episode as number,
    ...named,
  }
  return { language: wanted, query: { ...title, hash, size } }
}

/** Keep only the identity of the paired device. Each GET must supply its
 * own current pairing and PIN proofs, including after a seek or switch. */
function deviceSubtitleReader(
  player: string,
  playback: PlaybackRequest,
  session: string | undefined,
): InlineReader {
  const { household, attendees, film, season, episode } = playback
  return {
    key: JSON.stringify([player, attendees, film, season, episode, session]),
    async allows(request) {
      const origin = serverEnv().APP_ORIGIN
      const authorization = request.headers.get('authorization')
      const token = authorization
        ? /^Bearer ([\w.-]+)$/i.exec(authorization)?.[1]
        : origin && tvSubtitleBearer(request, origin)
      if (!token || !deviceBearer('', token) || devicePlayer(token) !== player)
        return false
      const engine = appLinkEngine()
      const access = await allowedPlayback(engine, playback, () =>
        engine.run(playbackCredential(household, attendees, token, session)),
      )
      return !(access instanceof Response)
    },
  }
}

async function castSubtitleReader(
  asking: Request,
): Promise<InlineReader | undefined> {
  const origin = serverEnv().APP_ORIGIN
  if (!origin || !isCastReceiver(asking)) return
  const key = await castVideoViewer(asking, origin)
  if (!key) return
  return {
    key,
    allows: async (request) => (await castVideoViewer(request, origin)) === key,
  }
}

/** Who alone may read the subtitles inside the file, when they are private. */
const subtitleReader = async (
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  request: PlaybackRequest,
  session: string | undefined,
  asking: Request,
) =>
  typeof token === 'string' &&
  (body.privateSubtitles === true || isWebTv(asking))
    ? deviceSubtitleReader(devicePlayer(token), request, session)
    : castSubtitleReader(asking)

/** The external subtitles of what a device or browser plays (#1942), for
 * whoever may play it. */
async function subtitlesPlayback(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  owner: Owner | undefined,
  asking: Request,
) {
  const request = playbackRequest(body)
  const wanted = request && subtitleQuery(body, request.film)
  if (!request || !wanted) return invalid()
  const session = typeof body.session === 'string' ? body.session : undefined
  const authorize = () =>
    engine.run(
      playbackCredential(request.household, request.attendees, token, session),
      owner ? { owner: owner.person } : undefined,
    )
  const access = await allowedPlayback(engine, request, authorize)
  if (access instanceof Response) return access
  const reader = await subtitleReader(token, body, request, session, asking)
  return translatedSubtitles(
    engine,
    wanted,
    request.household,
    !reader && (typeof token === 'string' || isCastReceiver(asking))
      ? { ...body, inline: undefined }
      : body,
    asking.signal,
    reader,
  )
}

/** The debrid's converted version of the file a browser plays (#2879), for
 * whoever may play it: the page reads its audio tracks and pieces, and no
 * byte of it passes through this server. */
async function conversionPlayback(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  owner?: Owner,
) {
  const request = playbackRequest(body)
  const conversion = conversionAsked(body)
  if (!request || !conversion) return invalid()
  const session = typeof body.session === 'string' ? body.session : undefined
  // On a TV it plays the title, as `resolver` does, which asks the terms too.
  const grant = typeof token === 'string' ? playCredential : playbackCredential
  const access = await allowedPlayback(engine, request, () =>
    engine.run(
      grant(request.household, request.attendees, token, session),
      owner ? { owner: owner.person } : undefined,
    ),
  )
  if (access instanceof Response) return access
  return convertedAnswer(access.output, conversion)
}

/** The same for the page of a TV's browser (#4026), by what its pairing
 * recorded: an app opens the file itself, and stays refused. */
async function tvPageConversion(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) {
  const paired = await engine.run(isTvPage(token))
  if (paired.exitCode !== 0) return result(paired)
  return paired.output.web
    ? conversionPlayback(engine, token, body)
    : forbidden()
}

/** The download to convert, and the key that opened it as the answer with the
 * file named it; a page from before #3450 names none. With `gave`, the page
 * says how the converter did with it instead (#4917). */
function conversionAsked({
  download,
  debridRef,
  gave,
}: Record<string, unknown>) {
  if (!downloadId(download)) return null
  if (debridRef !== undefined && typeof debridRef !== 'string') return null
  if (gave !== undefined && typeof gave !== 'boolean') return null
  return { download, debridRef, gave }
}

/** The key that opened a file. The Chave do Finder goes on with what it opened
 * after the Casa's keys stop resting, until one of them works again (#3451). */
function keyOfFile({ own, fallback }: OpenDebrids, reference?: string) {
  if (reference === undefined) {
    const [first] = keyOrder(own, fallback)
    // Whoever asks has a download, which only a debrid that converts names.
    return (
      first?.find(({ client }) => client.converted !== undefined) ?? first?.[0]
    )
  }
  const mine = own.find((one) => one.reference === reference)
  if (mine) return mine
  const failed = own.every(({ client }) => failedLately(client))
  return reference === fallback?.reference && failed ? fallback : undefined
}

/** The client of the key that opened a file, while the Casa may use it. */
function clientOfFile(credential: PlaybackCredential, reference?: string) {
  const openDebrids = openDebridsOf(credential)
  return openDebrids && keyOfFile(openDebrids, reference)?.client
}

/** A page says how the conversion of `download` ended: `gave` film or none. */
function conversionEnded(
  client: DebridClient,
  download: string,
  gave: boolean,
) {
  // One it is known to fail says nothing of the service (#4918).
  if (gave || !failedDownload(download)) converterEnded(client, gave)
  // The page waits for none of it.
  if (!gave) void checkFailedFile(client, download)
}

async function convertedAnswer(
  credential: PlaybackCredential,
  {
    download,
    debridRef,
    gave,
  }: NonNullable<ReturnType<typeof conversionAsked>>,
) {
  const client = clientOfFile(credential, debridRef)
  // The Casa may not use that key, or no more.
  if (debridRef !== undefined && !client) return forbidden()
  if (!client?.converted) return response({ error: 'no_source' }, 404)
  if (gave !== undefined) {
    conversionEnded(client, download, gave)
    return response({})
  }
  try {
    const file = await asPlay(client.account, async () =>
      client.converted?.(download, AbortSignal.timeout(10_000)),
    )
    if (file) return response(file)
    outsideFailed(client.service, 'converted file', new AnswerError('empty'))
    return response({ error: 'no_source' }, 404)
  } catch (error) {
    outsideFailed(client.service, 'converted file', error)
    return response({ error: 'provider_unavailable' }, 502)
  }
}

async function sharedConversion(
  { access }: SharedSession,
  body: Record<string, unknown>,
  { session, people }: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  const conversion = conversionAsked(body)
  if (!conversion) return invalid()
  const grant = await appEngine().run(
    playbackCredential(access.household, [...people], access, session),
  )
  return grant.exitCode === 0
    ? convertedAnswer(grant.output, conversion)
    : playbackDenied(grant.output.error)
}

/** Her other subtitle languages, in order (#2047): undefined when the
 * player sends none (an older client), null when the list is not one of
 * distinct known languages other than the first. */
function subtitleFallbacksOf(
  value: unknown,
  primary: string,
): string[] | undefined | null {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) return null
  const known = value.filter((l): l is string =>
    AUDIO_LANGUAGES.some((language) => language === l),
  )
  const distinct = new Set([primary, ...known]).size === known.length + 1
  return known.length === value.length && distinct ? known : null
}

/** The Casa a subtitle list is for, with its OpenSubtitles login (#1956),
 * read only when a download needs it. */
function subtitleAsker(engine: Engine, household: string): ForHousehold {
  const login = async () => {
    const read = await engine.run(openSubtitlesLoginOf(household))
    return read.exitCode === 0 ? read.output : null
  }
  return { household, login }
}

function subtitleListing(
  engine: Engine,
  wanted: NonNullable<ReturnType<typeof subtitleQuery>>,
  asker: ForHousehold,
  fallbacks: string[] | undefined,
  signal: AbortSignal,
  initial: boolean,
) {
  const readKey = async () => {
    const read = await engine.run(householdDeeplKey(asker.household))
    return read.exitCode === 0 ? read.output : null
  }
  let secret: Promise<string | null> | undefined
  const key = () =>
    (secret ??= readKey().catch((error: unknown) => {
      outsideFailed('deepl', 'subtitle key', error)
      return null
    }))
  const own = embeddedSubtitle(wanted.query, 'en')
  return async () => {
    const batch =
      fallbacks &&
      (await moreLanguages(
        wanted.query,
        wanted.language,
        fallbacks,
        asker,
        signal,
        initial,
        async () => !own && !!deeplTarget(wanted.language) && !!(await key()),
      ))
    if (batch && (initial || batch.primaryFound)) return batch
    signal.throwIfAborted()
    const found = await subtitlesWithTranslation(
      wanted.query,
      wanted.language,
      asker,
      key,
      Date.now(),
      own ? [own] : [],
      batch,
    )
    if (!batch) return found
    const ids = new Set(found.subtitles.map((s) => s.id))
    return {
      ...batch,
      ...found,
      subtitles: [
        ...found.subtitles,
        ...batch.subtitles.filter((s) => !ids.has(s.id)),
      ],
    }
  }
}

/** How long the subtitles wait for the file's hash. */
const ENDS_MS = 2500

/** What a page that cannot read its file asks for, with the hash that the
 * server reads in its place (#5449). */
async function knownFile<T extends { query: SubtitleQuery }>(
  wanted: T,
  household: string,
  fileLines: unknown,
): Promise<T> {
  if (fileLines === undefined || wanted.query.hash) return wanted
  const ends = await openedEnds(household, fileLines, ENDS_MS)
  return ends ? { ...wanted, query: { ...wanted.query, ...ends } } : wanted
}

/** What to look for at the subtitle providers, which may number the episode
 * that plays in another way (#5345). For a question that looks for subtitles:
 * one about the time of a subtitle names it, and the file by its hash. */
async function providerSubtitles(
  engine: Engine,
  wanted: NonNullable<ReturnType<typeof subtitleQuery>>,
) {
  const { imdb: film, season, episode } = wanted.query
  const media = { film, season, episode }
  if (!episodeMapping(media)) return wanted
  const selected = await selectedEpisode(engine, media)
  const catalogEpisode = selected && {
    episode: selected.episode,
    airDate: selected.airDate,
  }
  return { ...wanted, query: { ...wanted.query, catalogEpisode } }
}

type SubtitleListing = ReturnType<typeof subtitleListing>
type InlineSubtitles = Awaited<ReturnType<typeof inlineSubtitles>>

/** What `list` finds, and beside it the subtitles the streams bring, which the
 * first listing does not wait for. */
async function listedBeside(
  list: SubtitleListing,
  offers: Parameters<typeof inlineSubtitles>[0],
  initial: boolean,
  read: () => Promise<InlineSubtitles>,
) {
  if (!offers.length) return { listed: await list(), extra: [] }
  if (initial) return { listed: { ...(await list()), more: true }, extra: [] }
  const [listed, extra] = await Promise.all([list(), read()])
  return { listed, extra }
}

/** The subtitles and, with the Casa's DeepL key, a translation (#1944),
 * the ones found by the title aligned, with the file's delay (#1943); with
 * `delay` in the body, saves it instead. The key, and the Casa's
 * OpenSubtitles login (#1956) are read only after the playback was allowed,
 * and never sent back. */
async function translatedSubtitles(
  engine: Engine,
  title: NonNullable<ReturnType<typeof subtitleQuery>>,
  household: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  reader?: InlineReader,
) {
  // Sincronização automática (#2048): on unless the player turns it off.
  const autosync = body.autosync ?? true
  if (typeof autosync !== 'boolean') return invalid()
  if (body.alignment !== undefined)
    return alignmentAnswer(engine, title, household, body.alignment, autosync)
  const known = await knownFile(title, household, body.fileLines)
  const wanted = await providerSubtitles(engine, known)
  return listedSubtitles(
    engine,
    wanted,
    household,
    body,
    autosync,
    signal,
    reader,
  )
}

/** The answer of `translatedSubtitles` when a player asks for the time of a
 * subtitle, or for another one that has it. */
async function alignmentAnswer(
  engine: Engine,
  title: NonNullable<ReturnType<typeof subtitleQuery>>,
  household: string,
  alignment: unknown,
  autosync: boolean,
) {
  if (isForAnother(alignment)) {
    const { fileLines } = alignment as { fileLines?: unknown }
    const known = await knownFile(title, household, fileLines)
    // Those of the same release are looked for under the numbers of the list.
    const { query } = await providerSubtitles(engine, known)
    const answer = await anotherSubtitle(query, alignment, household, autosync)
    return answer ? response(answer) : invalid()
  }
  if (isByOpenedFile(alignment)) {
    const answer = await openedAlignment(alignment, household, autosync)
    return answer ? response(answer) : invalid()
  }
  const result = isByReference(alignment)
    ? await referenceAlignment(alignment, autosync, keptServed)
    : liveAlignment(alignment, autosync, keptServed)
  if (!result) return invalid()
  await keepConfirmed(title.query, alignment, result, { household })
  return response(result)
}

/** The answer of `translatedSubtitles` when it is asked for the list. */
async function listedSubtitles(
  engine: Engine,
  wanted: NonNullable<ReturnType<typeof subtitleQuery>>,
  household: string,
  body: Record<string, unknown>,
  autosync: boolean,
  signal: AbortSignal,
  reader?: InlineReader,
) {
  // What the device's local server read from the file (#1945) comes first:
  // its embedded track is a reference and a translation source.
  if (!keepReading(wanted.query, body)) return invalid()
  const fallbacks = subtitleFallbacksOf(body.subtitleFallbacks, wanted.language)
  if (fallbacks === null) return invalid()
  const asker = subtitleAsker(engine, household)
  const initial = body.initialSubtitles === true
  const list = subtitleListing(
    engine,
    wanted,
    asker,
    fallbacks,
    signal,
    initial,
  )
  let extra: InlineSubtitles = []
  const answer = await subtitleAnswer(
    wanted.query,
    body.delay,
    asker,
    async () => {
      const offers = selectedOffers(
        streamSubtitles(household, body.inline, titleOf(body)),
        wanted.query,
        wanted.language,
      )
      const found = await listedBeside(list, offers, initial, () =>
        inlineSubtitles(offers, signal, body.inline, reader),
      )
      extra = found.extra
      return found.listed
    },
    autosync,
  )
  if (!answer) return invalid()
  // Private dialogue must never enter the persistent sync stores.
  const result = withLocalReading(
    wanted.query,
    wanted.language,
    answer,
    autosync && body.liveSpeech !== true,
  )
  if (!extra.length || !('subtitles' in result)) return response(result)
  const subtitles = [...result.subtitles, ...extra]
  return response({ ...result, subtitles })
}

async function sharedSubtitles(
  body: Record<string, unknown>,
  film: string,
  household: string,
  signal: AbortSignal,
) {
  const wanted = subtitleQuery(body, film)
  if (!wanted) return invalid()
  return translatedSubtitles(appEngine(), wanted, household, body, signal)
}

function curatedAuthorization(
  authorizePlayback: () => Promise<Outcome<PlaybackCredential>>,
) {
  return async (key?: string) => {
    const current = await authorizePlayback()
    if (current.exitCode !== 0) return playbackDenied(current.output.error)
    return key === undefined || sameService(current.output, key)
      ? null
      : response({ error: 'unauthorized' }, 401)
  }
}

/** The choices of the quality she picked first, then the next ones down
 * (`groupOf`), and above it the nearest first. The active output supplies
 * the target in automatic mode. */
function byQuality<T extends { resolution?: unknown }>(
  choices: readonly T[],
  {
    exactQuality,
    outputResolution,
    pickedQuality,
  }: Pick<SourceOptions, 'exactQuality' | 'outputResolution' | 'pickedQuality'>,
): T[] {
  const target = exactQuality ?? (pickedQuality ? undefined : outputResolution)
  if (target === undefined) return [...choices]
  const height = ({ resolution }: T) =>
    validResolution(resolution) ? resolution : 0
  const place = (choice: T) => groupOf({ resolution: height(choice) }, target)
  // Two above it are Infinity both, whose difference is no number.
  return choices.toSorted(
    (a, b) => place(a) - place(b) || height(a) - height(b),
  )
}

const underCap = (
  choices: ReturnType<typeof playbackChoices>,
  cap: number | undefined,
) =>
  choices.filter(
    ({ resolution }) =>
      cap === undefined ||
      resolution === undefined ||
      (validResolution(resolution) && resolution <= cap),
  )

async function curatedPlayback(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  request: PlaybackRequest,
  options: PlaybackSource[],
  credential: PlaybackCredential,
  authorizePlayback: () => Promise<Outcome<PlaybackCredential>>,
  recovery: PlaybackRecovery,
) {
  const { from } = request
  const asked = sourceOptions(body)
  const { cap, failedFiles, step, preparingOnly, preferredFile } = asked
  const choices = underCap(playbackChoices(options, credential), cap)
  if (listing(body))
    return response(
      playbackOptions(choices, request.household, body, undefined),
    )
  const ranked = byQuality(choices, asked)
  preferFile(ranked, preferredFile, (c) => playbackFile(c.authorized))
  const [extras, selected] = await Promise.all([
    episodeExtras(engine, request, body, credential),
    nextSource(
      body.manual === true
        ? choices.filter((c) => c.next === from + 1)
        : ranked,
      recovery,
      {
        from,
        failedFiles,
        step,
        preparingOnly,
        resolution: body.resolution,
      },
      curatedAuthorization(authorizePlayback),
    ),
  ])
  if (selected instanceof Response) return selected
  const title =
    body.title === true
      ? await receiverTitle(engine, token, request, options)
      : undefined
  if (title instanceof Response) return title
  const { url, next } = selected
  return response({
    url,
    next,
    remaining: selected.remaining,
    rejectedFiles: selected.rejectedFiles,
    skipped: selected.rejectedFiles?.length,
    fileId: failedFiles && selected.fileId,
    title,
    ...audioExtras(extras, request, audioFileKey(url)),
    ...playbackOptions(choices, request.household, body, selected.resolution),
  })
}

const validDownloadQuality = (value: unknown): value is number | undefined =>
  value === undefined || positive(value)

type Choice = {
  next: number
  resolution?: unknown
  route?: 'torrent'
  selfSufficient?: true
  toFetch?: true
  tooHeavy?: true
} & Partial<Omit<Stream, 'resolution'>>

/** A listing names audio it advertises; only the device confirms a track, or
 * the server in the header or the playlist of a link (#3661, #3662), or in what
 * it `heard` of a debrid's file (#3778), whose audio is then no guess. */
function audioDetail(
  stream: Omit<Choice, 'next' | 'resolution'>,
  heard?: string[],
) {
  const confirmed = linkAudio(stream) ?? heard
  if (confirmed)
    return { audio: confirmed, audioEvidence: 'confirmed' as const }
  const { audio, ambiguousAudio, assumedAudio } = stream
  return {
    audio,
    audioEvidence: audio?.length ? ('advertised' as const) : undefined,
    ambiguousAudio,
    assumedAudio,
  }
}

/** Whether an addon listed the source, and the hash names it. */
const isListed = (choice: Choice): choice is Choice & { hash: string } =>
  choice.hash !== undefined

/** What each source is, for the player's list of them (#2046). */
const sourceDetail = (
  household: string,
  title: string,
  { next, resolution, ...stream }: Choice,
  heard?: string[],
) =>
  ({
    next,
    resolution: validResolution(resolution) ? resolution : undefined,
    fileId: stream.hash
      ? playbackFile({ hash: stream.hash, index: stream.index })
      : undefined,
    release: publicName(stream, stream.release),
    inline: inlineToken(household, stream.inline, title),
    codec: stream.codec,
    audioCodec: stream.audioCodec,
    hdr: stream.hdr,
    size: stream.size,
    ...audioDetail(stream, heard),
    channels: stream.channels,
    addons: stream.addons,
    selfSufficient: stream.selfSufficient,
    unplayable: stream.unplayable,
    toFetch: stream.toFetch,
    unshown: stream.unshown,
    converts: stream.converts,
    camera: stream.camera,
  }) satisfies SourceDetail

/** Whether the network of the device carries the file (#5448); undefined when
 * nobody knows, and of a torrent whose turn it does not change (#5593). */
const fits = (
  { size, route, tooHeavy }: Choice,
  { networkSpeed, titleLength }: Record<string, unknown>,
) => {
  const carried = carriedSize(networkSpeed, titleLength)
  if (!carried || !size) return undefined
  if (size <= carried) return true
  return route === 'torrent' && !tooHeavy ? undefined : false
}

/** The torrent behind a file the device plays by its own peers, for it to
 * check whether anyone shares it before asking for the file (#2699). */
const checked = (
  { route, hash, index, trackers }: Choice,
  body: Record<string, unknown>,
) =>
  body.check === true && body.torrents === true && route === 'torrent' && hash
    ? { infoHash: hash, fileIdx: index, trackers: trackers ?? [] }
    : undefined

/** Nobody knows the original: what its country speaks, to choose a file's voice
 * by. It orders no list and is no label (#6130). */
const guessedOf = (
  listed: boolean,
  { guessedOriginal: guessed }: Record<string, unknown>,
) => (listed && strings(guessed) ? guessed : undefined)

function playbackOptions(
  choices: Choice[],
  household: string,
  body: Record<string, unknown>,
  resolution: unknown,
) {
  const listed = body.sources === true
  const sources = listed ? choices.map((c) => c.next) : undefined
  // Read now: this play may have learned them after it ranked the files.
  const heard = listed ? knownAudio(choices.filter(isListed)) : undefined
  const sourceDetails = heard
    ? choices.map((c) => ({
        ...sourceDetail(
          household,
          titleOf(body),
          c,
          isListed(c) ? heard.get(c) : undefined,
        ),
        torrent: checked(c, body),
        fits: fits(c, body),
      }))
    : undefined
  // The language "Áudio original" stands for, for the player's tracks (#2702),
  // and what the list of sources says "Dublado" by (#3645).
  const originalAudio =
    (listed || body.audio === 'original') && strings(body.originalAudio)
      ? originalOrder(body.originalAudio, choices, playedTitle(body))
      : undefined
  const guessedOriginal = guessedOf(listed, body)
  if (body.qualities !== true)
    return { sources, sourceDetails, originalAudio, guessedOriginal }
  const heights = choices.map((c) => c.resolution).filter(validResolution)
  return {
    sources,
    sourceDetails,
    originalAudio,
    guessedOriginal,
    qualities: [...new Set(heights)],
    resolution: validResolution(resolution) ? resolution : undefined,
  }
}

function playbackDenied({ code, reason }: { code: string; reason?: string }) {
  if (reason === 'profile_locked') return response({ error: 'locked' }, 403)
  if (gateRefusal(reason)) return response({ error: reason }, 403)
  if (code === 'invalid_usage' || code === 'closed_session') return invalid()
  return ['not_found', 'unknown_household'].includes(code)
    ? response({ error: 'unauthorized' }, 401)
    : response({ error: 'unavailable' }, 503)
}

const validResolution = (value: unknown): value is number =>
  validOffset(value) && value > 0 && value <= 8640

function playbackChoices(
  options: PlaybackSource[],
  credential: PlaybackCredential,
) {
  return options.flatMap((source, index) => {
    const authorized = authorizedSource(source, credential)
    return authorized
      ? [{ authorized, next: index + 1, resolution: source.resolution }]
      : []
  })
}

async function authorizedLink(
  authorized: ReturnType<typeof playbackChoices>[number]['authorized'],
  signal: AbortSignal,
  revalidate: (key?: string) => Promise<Response | null>,
  stop?: (error: Response, key: string) => never,
) {
  if (!('key' in authorized)) return authorized.url
  if (signal.aborted) return addonFailure('provider_unavailable')
  const result = await premiumize(authorized, signal)
  if (signal.aborted) return addonFailure('provider_unavailable')
  if (result instanceof Response && stop) stop(result, authorized.key)
  // A provider round trip can outlive the grant or a service change.
  return (await revalidate(authorized.key)) ?? result
}

function eligibleSources(
  choices: ReturnType<typeof playbackChoices>,
  from: number,
  failedFiles: ReadonlySet<string> | undefined,
  resolution: unknown,
) {
  return choices.filter(
    (choice) =>
      untried(
        choice.next,
        from,
        failedFiles,
        playbackFile(choice.authorized),
      ) &&
      (resolution === undefined || choice.resolution === resolution),
  )
}

function playbackDeadline(cancel?: AbortSignal, ms = 8000) {
  const deadline = AbortSignal.timeout(ms)
  return cancel ? AbortSignal.any([cancel, deadline]) : deadline
}

function distinctChoices(choices: ReturnType<typeof playbackChoices>) {
  const seen = new Set<string>()
  return choices.filter(({ authorized }) => {
    const id = playbackFile(authorized)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

function curatedProbe(
  { failures, signal: cancel }: PlaybackRecovery,
  revalidate: (key?: string) => Promise<Response | null>,
) {
  // Stop both reads before checking the grant again on a service failure.
  const outage = new AbortController()
  const signal = AbortSignal.any([
    playbackDeadline(cancel, 55000),
    outage.signal,
  ])
  let failedKey: string | undefined
  function stop(error: Response, key: string): never {
    failedKey = key
    outage.abort(error)
    throw error
  }
  async function probe(
    { authorized }: ReturnType<typeof playbackChoices>[number],
    work: AbortSignal,
  ) {
    const url = await authorizedLink(authorized, work, revalidate, stop)
    work.throwIfAborted()
    if (url instanceof Response) throw url
    if (!url) failures.set(playbackFile(authorized), 'no_source')
    return url
  }
  async function failure(error: unknown) {
    if (!(error instanceof Response))
      return addonFailure('provider_unavailable')
    if (failedKey === undefined) return error
    return (await revalidate(failedKey)) ?? error
  }
  return { signal, probe, failure }
}

async function recoverCurated(
  choices: ReturnType<typeof playbackChoices>,
  recovery: PlaybackRecovery,
  revalidate: (key?: string) => Promise<Response | null>,
) {
  const candidates = distinctChoices(choices)
  const { signal, probe, failure } = curatedProbe(recovery, revalidate)
  try {
    const { candidate, result, failed } = await rankedRecovery(
      candidates,
      signal,
      probe,
      'link',
    )
    if (!candidate) {
      const fileId = playbackFile(candidates[0]!.authorized)
      recovery.failures.delete(fileId)
      return unavailableFile({
        fileId,
        next: candidates[0]!.next,
        remaining: 0,
      })
    }
    const denied = await revalidate(
      'key' in candidate.authorized ? candidate.authorized.key : undefined,
    )
    if (denied) return denied
    signal.throwIfAborted()
    return {
      url: result,
      next: candidate.next,
      fileId: playbackFile(candidate.authorized),
      resolution: candidate.resolution,
      remaining: candidates.length - failed.length - 1,
      rejectedFiles: failed.length
        ? failed.map((c) => playbackFile(c.authorized))
        : undefined,
    }
  } catch (error) {
    return failure(error)
  }
}

async function nextSource(
  choices: ReturnType<typeof playbackChoices>,
  recovery: PlaybackRecovery,
  {
    from,
    failedFiles,
    step,
    preparingOnly,
    resolution,
  }: {
    from: number
    failedFiles: ReadonlySet<string> | undefined
    step: boolean
    preparingOnly: boolean
    resolution: unknown
  },
  revalidate: (key?: string) => Promise<Response | null>,
) {
  if (resolution !== undefined && !validResolution(resolution)) return invalid()
  const candidates = eligibleSources(choices, from, failedFiles, resolution)
  if (step && !preparingOnly && failedFiles?.size && candidates.length > 1)
    return recoverCurated(candidates, recovery, revalidate)
  return openCurated(
    candidates,
    playbackDeadline(recovery.signal),
    step,
    revalidate,
  )
}

async function openCurated(
  candidates: ReturnType<typeof playbackChoices>,
  signal: AbortSignal,
  step: boolean,
  revalidate: (key?: string) => Promise<Response | null>,
) {
  const remaining = step
    ? remainingFiles(candidates.map((c) => c.authorized))
    : undefined
  for (const source of candidates) {
    const { authorized } = source
    const url = await authorizedLink(authorized, signal, revalidate)
    if (url instanceof Response) return url
    if (!url && step)
      return unavailableFile({
        fileId: playbackFile(authorized),
        next: source.next,
        remaining,
      })
    if (url)
      return {
        url,
        rejectedFiles: undefined,
        remaining,
        fileId: playbackFile(authorized),
        next: source.next,
        resolution: source.resolution,
      }
  }
  return response({ error: 'no_source' }, 404)
}

type Play = (
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
  owner: undefined,
  asking: Request,
) => Promise<Response>

function viewingReply(saved: Outcome<{ saved: boolean; conflict?: number }>) {
  // Older Finders remove a queued entry on every 2xx response.
  if (saved.exitCode === 0 && saved.output.conflict !== undefined)
    return response(saved.output, 409)
  return result(saved)
}
function viewingDetails(body: Record<string, unknown>) {
  const details = syncDetails(body)
  if (!details || body.manual === undefined) return details
  if (
    body.manual !== true ||
    !details.completed ||
    body.episodeId !== undefined
  )
    return null
  const { expectedRating } = body
  if (expectedRating !== undefined && typeof expectedRating !== 'number')
    return null
  return { ...details, manual: true, expectedRating }
}

function syncDetails(body: Record<string, unknown>) {
  const { at, completed, rating, membership } = body
  if (at !== undefined && typeof at !== 'number') return null
  if (membership !== undefined && typeof membership !== 'string') return null
  if (rating !== undefined && typeof rating !== 'number') return null
  if (completed !== undefined && typeof completed !== 'boolean') return null
  return { at, completed, rating, membership }
}

/** Keep the whole catalog for marking history. Only the initial list
 * needs availability, a season refresh just adds stills and synopses. */
async function pairedEpisodes(
  engine: Engine,
  token: string,
  person: string,
  show: string,
  season?: number,
  reveal?: string,
  attendees: string[] = [person],
) {
  if (season !== undefined) {
    const kept = await engine.run(tvTitles(token, person, [show], attendees))
    if (kept.exitCode !== 0) return result(kept)
    if (!kept.output.includes(show))
      return response({ error: 'not_found' }, 404)
  }
  const catalog = await engine.run(
    tvEpisodes(token, person, show, season, reveal, attendees),
  )
  if (catalog.exitCode !== 0 || season !== undefined) return result(catalog)
  const profiles = await engine.run(tvProfiles(token))
  if (profiles.exitCode !== 0) return result(profiles)
  const { household } = profiles.output
  const grant = await engine.run(
    playbackCredential(household, attendees, token),
  )
  const available = episodeAvailability()
  // Without them the answer still stands: only a download kept under an
  // Episódio's old id waits for the next read.
  const former = valueOrCode(
    'former episodes',
    await engine.run(formerEpisodes(show)),
  )
  return response({
    ...catalog.output,
    episodes: catalog.output.episodes.map((item) => ({
      ...item,
      // An app from before #4225 names a download by this alone; the client
      // takes it out again (`seasons`).
      ...(item.hidden && { title: `Episódio ${item.number}` }),
      // The phone's downloads move from these ids to this one (#4137).
      ...(former?.has(item.episode) && { former: former.get(item.episode) }),
      playable:
        grant.exitCode === 0 &&
        !!item.season &&
        !!item.number &&
        available(household, show, item.season, item.number, grant.output),
    })),
  })
}

/** The Termos de reprodução accepted (#2611) by `person`, a profile of the
 * paired device or of the Casa browser, or the signed-in Dono herself. */
async function acceptTerms(
  engine: Engine,
  token: string | BrowserAccess | null,
  { household, person, version }: Record<string, unknown>,
  owner?: Owner,
) {
  if (
    typeof household !== 'string' ||
    typeof person !== 'string' ||
    typeof version !== 'number'
  )
    return invalid()
  const accept = acceptPlaybackTerms({ household, person, version, token })
  return result(
    await engine.run(accept, owner ? { owner: owner.person } : undefined),
  )
}

/** `POST relatorios` (#2925): whether the failures of `person`'s Conta are
 * reported on their own, and the strip about it she still has. With
 * `automatic` or `notice` in the body it changes them first. `reports` is
 * null for a profile without a Conta. The caller checked who she is. */
export async function failureReportSettings(
  engine: Engine,
  person: string,
  { automatic, notice }: Record<string, unknown>,
) {
  if (automatic !== undefined && typeof automatic !== 'boolean')
    return invalid()
  if (notice !== undefined && notice !== 'shown' && notice !== 'closed')
    return invalid()
  const stands = await engine.run(
    automatic === undefined && notice === undefined
      ? failureReportChoice(person)
      : setFailureReportChoice({ person, automatic, notice }),
  )
  return stands.exitCode === 0
    ? response({ reports: stands.output })
    : result(stands)
}

/** The same on a paired device, for the profile in use: one of its Casa's,
 * with the PIN given when it has one. */
async function deviceReports(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) {
  const roster = await engine.run(tvProfiles(token))
  if (roster.exitCode !== 0) return result(roster)
  const profile = roster.output.profiles.find((p) => p.person === body.person)
  if (!profile) return invalid()
  return profile.locked
    ? response({ error: 'profile_locked' }, 403)
    : failureReportSettings(engine, profile.person, body)
}

/** The POST operations of a paired TV, by the last segment of the path. */
const PLAY: Readonly<Record<string, Play>> = {
  ...TV_SOCIAL,
  resolver: resolvePlayback,
  conferir: checkPlayback,
  'termos-reproducao': acceptTerms,
  relatorios: deviceReports,
  'audio-anime': forProfile(({ as, owner }, body) =>
    saveAnimeVoice(as, owner.person, body),
  ),
  legendas: subtitlesPlayback,
  conversao: tvPageConversion,
  baixar: pairedDownload,
  transmitir: casting,
  episodios: async (
    engine,
    token,
    { person, show, season, reveal, attendees },
  ) =>
    (attendees === undefined || strings(attendees)) &&
    (reveal === undefined || typeof reveal === 'string') &&
    typeof person === 'string' &&
    typeof show === 'string' &&
    (season === undefined ||
      (typeof season === 'number' && Number.isSafeInteger(season)))
      ? pairedEpisodes(engine, token, person, show, season, reveal, attendees)
      : invalid(),
  'episodio-visto': async (engine, token, { show, episode, attendees }) =>
    typeof show === 'string' &&
    typeof episode === 'string' &&
    strings(attendees)
      ? result(
          await engine.run(tvWatchedEpisode(token, show, episode, attendees)),
        )
      : invalid(),
  sincronizar: async (engine, token, body) => {
    const { id, person, film, day, position } = body
    const details = viewingDetails(body)
    if (
      typeof id !== 'string' ||
      typeof person !== 'string' ||
      typeof film !== 'string' ||
      typeof day !== 'string' ||
      !validOffset(position)
    )
      return invalid()
    if (!details) return invalid()
    const target = positionSelection({ ...body, completed: undefined })
    if (target === null || typeof target === 'string') return invalid()
    const data = { id, person, film, day, position }
    const event = { ...data, ...details, target }
    return viewingReply(await engine.run(tvSync(token, event)))
  },
  posicao: (engine, token, body, _, asking) =>
    reportPosition(
      engine,
      token,
      body,
      playedFrom(devicePlayer(token), asking),
    ),
  explorar: async (engine, token, { person, ...asked }) => {
    if (typeof person !== 'string') return invalid()
    const access = await engine.run(tvProfiles(token))
    if (access.exitCode !== 0) return result(access)
    const profile = access.output.profiles.find((p) => p.person === person)
    if (!profile) return invalid()
    if (profile.locked) return forbidden()
    if (asked.calendar !== undefined) {
      const { calendar, timeZone } = asked
      if (
        !object(calendar) ||
        typeof timeZone !== 'string' ||
        timeZone.length > 100
      )
        return invalid()
      const search = releasesSearch(calendar)
      if (!search.vista) return invalid()
      const page = await engine.run(releaseCalendar(search, timeZone, person), {
        owner: person,
      })
      if (page.exitCode !== 0) logEngineError(page)
      return result(page)
    }
    return discover(engine, access.output, { ...asked, person })
  },
  // The title page (#2153): the view model the web's `/filme` reads.
  gosto: (engine, token, body) => appTaste(engine, token, body, result),
  titulo: async (engine, token, body) => {
    const read = nameRead(body.part)
    if (read) return read(engine, token, body, logEngineError, result)
    const asked = askedOf(body)
    if (!asked) return invalid()
    return titleRead(body.part)(engine, token, asked, logEngineError, result)
  },
  acao: async (engine, token, body) => {
    const asked = askedOf(body)
    return asked
      ? appTitleAction(engine, token, asked, body, logEngineError, result)
      : invalid()
  },
  buscar: async (engine, token, { person, query, attendees }) =>
    typeof person === 'string' &&
    validLookupQuery(query) &&
    (attendees === undefined || strings(attendees))
      ? carded(
          engine,
          person,
          await engine.run(tvSearch(token, person, query, attendees)),
        )
      : invalid(),
  remover: async (engine, token, { person, film }) =>
    typeof person === 'string' && typeof film === 'string'
      ? result(await engine.run(dismissPlayback(token, person, film)))
      : invalid(),
  // Para ver (#3682) of the profile the device has open, narrowed by
  // `attendees` as the shelves below are.
  'para-ver': forProfile(
    async ({ as, owner: { person } }, body, _engine, token) => {
      const { attendees } = body
      if (attendees !== undefined && !strings(attendees)) return invalid()
      return result(
        await ownToWatch(as, { access: token, person, attendees }, body),
      )
    },
  ),
  // The title behind a face of "Quem vai assistir?" (#3971): the only answer
  // about a profile whose PIN is due, so it goes out as the engine gives it.
  'perfil-fundo': async (engine, token, { person }) =>
    typeof person === 'string'
      ? result(await engine.run(tvProfileTitle(token, person)))
      : invalid(),
  // In a group's home, `attendees` narrows the chooser's rows to the
  // youngest child among them (#1957).
  prateleiras: async (engine, token, { person, attendees, timeZone }) =>
    typeof person === 'string' &&
    (attendees === undefined || strings(attendees))
      ? cardedShelves(
          engine,
          person,
          await engine.run(
            tvShelves(token, person, episodeAvailability(), attendees),
          ),
          attendees,
          // An app from before #4225 sends none, and shows no day on a card of
          // Próximos episódios: it goes on without that row.
          typeof timeZone === 'string' ? timeZone : null,
        )
      : invalid(),
  sessao: deviceFilmRequest,
  // The Sessões of the Casa on its screen (#2156): the list (or, with
  // `home`, what Início shows that profile, #2944), and one as
  // the Sessão's view model, `{same: true}` while its revision holds.
  sessoes: async (engine, token, body) =>
    result(
      typeof body.home === 'string'
        ? await deviceHomeSessions(engine, token, body.home)
        : await deviceSessions(engine, token, body.includeTold === true),
    ),
  'sessao-ler': async (engine, token, { session, revision, person, shared }) =>
    typeof session === 'string' &&
    (revision === undefined || typeof revision === 'string') &&
    (person === undefined || typeof person === 'string')
      ? result(
          await deviceSessionRead(
            engine,
            token,
            session,
            revision,
            person,
            shared === true,
          ),
        )
      : invalid(),
  'sessao-contar': async (engine, token, body) =>
    typeof body.person !== 'string'
      ? invalid()
      : tellsWhole(body)
        ? sessionTelling(engine, body, body.person, token)
        : sessionResponse(engine, body, body.person, token),
  'sessao-editar': async (engine, token, body) =>
    typeof body.person === 'string'
      ? editBillboard(engine, body, body.person, token)
      : invalid(),
  // A Voto for the profile chosen on the device (#2172).
  'sessao-votar': async (engine, token, body) => {
    const asked = deviceVoteAsked(body)
    return asked && typeof body.person === 'string'
      ? result(await deviceVote(engine, token, body.person, asked))
      : invalid()
  },
  hoje: async (engine, token, { session, film }) =>
    typeof session === 'string' && typeof film === 'string'
      ? result(await engine.run(tvTonight(token, session, film)))
      : invalid(),
  impressao: async (engine, token, body) => {
    const access = await engine.run(tvProfiles(token))
    return access.exitCode === 0 ? fingerprintUpload(body) : result(access)
  },
  assistida: async (engine, token, { film, viewers, day }) =>
    typeof film === 'string' &&
    Array.isArray(viewers) &&
    viewers.every(viewer) &&
    (day === undefined || typeof day === 'string')
      ? result(await engine.run(tvWatched(token, film, viewers, day)))
      : invalid(),
}

/** A search's titles with their cards (#2151), as the web's draw them. */
async function carded<F extends { id: string }>(
  engine: Engine,
  person: string,
  found: Outcome<{ films: readonly F[] }>,
) {
  if (found.exitCode !== 0) return result(found)
  const films = await withTitleCards(engine, person, found.output.films)
  return response({ ...found.output, films })
}

function cardedRows<Row extends ShelfRow>(
  engine: Engine,
  person: string,
  rows: readonly Row[],
  attendees?: readonly string[],
  timeZone?: string | null,
) {
  return homeRows(
    engine,
    person,
    rows,
    (film, card) => [{ ...film, ...card }],
    attendees,
    timeZone,
  )
}

/** `cardedRows` of a device's read, or the engine's refusal. */
async function cardedShelves<Row extends ShelfRow>(
  engine: Engine,
  person: string,
  read: Outcome<{
    shelves: readonly Row[]
    unfinished: readonly { id: string }[]
  }>,
  attendees?: readonly string[],
  timeZone?: string | null,
) {
  if (read.exitCode !== 0) return result(read)
  const [rows, unfinished] = await Promise.all([
    cardedRows(engine, person, read.output.shelves, attendees, timeZone),
    withMarks(engine, person, read.output.unfinished),
  ])
  return response({ ...read.output, ...rows, unfinished })
}

/** The Impressão do áudio of the file a device played (#1947): kept, and
 * the markers found for that file answered. */
function fingerprintUpload(body: Record<string, unknown>) {
  const { film: show, season, episode, audioFile } = body
  const points = decodePoints(body.points)
  if (
    typeof show !== 'string' ||
    typeof season !== 'number' ||
    typeof episode !== 'number' ||
    !points
  )
    return invalid()
  const found = recordFingerprint({ show, season, episode }, audioFile, points)
  return found ? response(found) : invalid()
}

async function personalFingerprint(
  engine: Engine,
  body: Record<string, unknown>,
  owner: Owner,
) {
  const target = playbackTarget(body)
  if (!target || !(await personalSource(engine, owner, target, body)))
    return invalid()
  return fingerprintUpload(body)
}

function play(
  engine: Engine,
  action: string,
  token: string,
  body: unknown,
  asking: Request,
) {
  const handle = Object.hasOwn(PLAY, action) ? PLAY[action] : undefined
  if (!handle) return response({ error: 'not_found' }, 404)
  return object(body)
    ? handle(engine, token, body, undefined, asking)
    : invalid()
}

function soleViewer(viewers: unknown, owner: Owner): viewers is [TvViewer] {
  return (
    Array.isArray(viewers) &&
    viewers.length === 1 &&
    viewer(viewers[0]) &&
    viewers[0].person === owner.person
  )
}

function positionSelection(body: Record<string, unknown>, session?: string) {
  const { season, episode, episodeId, completed } = body
  if ([season, episode, episodeId, completed].every((v) => v === undefined))
    return session
  if (!positive(season) || !positive(episode) || typeof episodeId !== 'string')
    return null
  if (completed !== undefined && typeof completed !== 'boolean') return null
  return { season, number: episode, episode: episodeId, completed, session }
}

function positionRevisions(value: unknown) {
  return Array.isArray(value) && value.every(validOffset) ? value : undefined
}

function positionViewers({
  person,
  attendees = [person],
  chooser,
}: Record<string, unknown>) {
  if (!strings(attendees)) return null
  if (chooser !== undefined && typeof chooser !== 'string') return null
  return { attendees, chooser }
}

function positionAccess(
  access: Parameters<typeof tvPosition>[0],
  body: Record<string, unknown>,
  owner?: Owner,
) {
  if (typeof access === 'string') return access
  const { person, attendees, checkpoint, previous } = body
  if (owner && (person !== owner.person || attendees !== undefined)) return null
  if (!validCheckpoint(checkpoint) || !validCheckpoint(previous)) return null
  return { ...access, checkpoint, previous }
}

/** A position needs the revisions it saw, and a length (#1973) is a
 * positive number of ms; null when either is wrong. */
function validProgress(
  position: unknown,
  expected: unknown,
  duration: unknown,
) {
  if (position !== undefined && !(validOffset(position) && expected))
    return null
  if (duration !== undefined && !positive(duration)) return null
  return { position, duration }
}

/** The report `body` makes of where it plays, or why it is none. */
function positionReport(
  access: Parameters<typeof tvPosition>[0],
  body: Record<string, unknown>,
  session: string | undefined,
) {
  const { film, position, revisions, duration } = body
  const expected = positionRevisions(revisions)
  const target = positionSelection(body, session)
  const viewers = positionViewers(body)
  if (target === null || typeof film !== 'string') return 'invalid_target'
  if (!viewers) return 'invalid_viewers'
  const checkpoint = typeof access === 'string' ? body.checkpoint : undefined
  if (!validCheckpoint(checkpoint)) return 'invalid_checkpoint'
  if (position !== undefined && !expected) return 'invalid_revisions'
  const progress = validProgress(position, expected, duration)
  if (!progress) return 'invalid_progress'
  return { ...viewers, film, progress, expected, target, checkpoint }
}

/** Why the engine refused a position, when the player can tell what to do. */
function refusedPosition({ reason, code }: { reason?: string; code: string }) {
  if (reason === 'invalid_progress' || reason === 'stale_revisions')
    return reason
  return code === 'invalid_usage' && !reason ? 'invalid_selection' : undefined
}

async function reportPosition(
  engine: Engine,
  access: Parameters<typeof tvPosition>[0],
  body: Record<string, unknown>,
  from: PlayedFrom,
  owner?: Owner,
  session?: string,
) {
  function positionRefusal(reason: string) {
    console.warn('Playback position refused', reason)
    // Keep the generic response for browsers and older devices.
    if (typeof access !== 'string' || body.checkpoint === undefined)
      return invalid()
    return response({ error: 'invalid_request', reason }, 400)
  }
  const report = positionReport(access, body, session)
  if (typeof report === 'string') return positionRefusal(report)
  const source = positionAccess(access, body, owner)
  if (!source) return invalid()
  const { progress } = report
  const saved = await engine.run(
    tvPosition(
      source,
      report.attendees,
      report.film,
      progress.position,
      report.expected,
      report.target,
      report.chooser,
      progress.duration,
      report.checkpoint,
    ),
    owner ? { owner: owner.person } : undefined,
  )
  const refused =
    saved.exitCode === 0 ? undefined : refusedPosition(saved.output.error)
  return refused ? positionRefusal(refused) : positionAnswer(saved, body, from)
}

function positionAnswer(
  saved: Outcome<unknown>,
  body: Record<string, unknown>,
  from: PlayedFrom,
) {
  // Asking for the place alone plays nothing.
  if (saved.exitCode === 0 && body.position !== undefined) {
    playGoesOn(playId(from, body), from.network)
    // It has a picture, or she left: nothing more of it is searched for (#5012).
    keptPlace(from.player, titleOf(body))
  }
  return leftHousehold(saved) ? response({ error: 'left' }, 401) : result(saved)
}

/** Whether the Casa itself refused, having taken out who asks (#3373). A
 * session a restart forgot never gets here: its 401 says nothing of the
 * Casa, and the film goes on. */
const leftHousehold = (done: Outcome<unknown>) =>
  done.exitCode !== 0 &&
  (done.output.error.code === 'unknown_household' ||
    done.output.error.reason === 'household_access_ended')

async function watchEpisode(
  engine: Engine,
  body: Record<string, unknown>,
  owner: Owner,
  target: { household: string; film: string },
) {
  const { season, episode, viewers } = body
  if (!positive(season) || !positive(episode) || !soleViewer(viewers, owner))
    return invalid()
  const person = owner.person
  const session = { owner: person }
  const access = await engine.run(
    playbackCredential(target.household, [person], null),
    session,
  )
  if (access.exitCode !== 0) return result(access)
  const show = target.film
  const catalog = await engine.run(showEpisodes({ show, whole: true }), session)
  if (catalog.exitCode !== 0) return result(catalog)
  const matches = catalog.output.episodes.filter(
    (e) => e.season === season && e.number === episode,
  )
  if (matches.length !== 1) return invalid()
  const [selected] = matches
  const today = await engine.run(requestToday)
  if (today.exitCode !== 0) return result(today)
  const saved = await engine.run(
    markEpisodes({
      person,
      show,
      episodes: [selected.episode],
      date: today.output,
      source: 'Finder',
      author: { name: owner.name, email: owner.email },
    }),
    session,
  )
  return saved.exitCode === 0
    ? response({ watched: today.output })
    : result(saved)
}

async function personalSource(
  engine: Engine,
  owner: Owner,
  target: { household: string; film: string },
  body: Record<string, unknown>,
) {
  if (dynamicSources())
    return addonHousehold(engine.run, owner.person, [target])
  return playbackSources({
    ...target,
    season: body.season,
    episode: body.episode,
  })?.length
}
/** Remover de Continuar assistindo from her own browser (#2030): the
 * APK's removal, so the TV's row drops the title too. Needs no source. */
async function personalDismiss(
  engine: Engine,
  _token: null,
  body: Record<string, unknown>,
  owner: Owner,
) {
  const { person, film } = body
  if (
    !validFilmId(film) ||
    (person !== undefined && typeof person !== 'string')
  )
    return invalid()
  const target = playbackTarget(body)
  if (body.household !== undefined && !target) return invalid()
  const who = person ?? owner.person
  const dismiss = dismissPlayback(
    target ? { household: target.household } : null,
    who,
    film,
  )
  return result(await engine.run(dismiss, { owner: owner.person }))
}

/** The Aparência da legenda her player's Opções chose (#2045): saved on
 * her account, so the phone and the TV show it too. */
async function personalAppearance(
  engine: Engine,
  _token: null,
  { person, appearance }: Record<string, unknown>,
  owner: Owner,
) {
  if (
    !object(appearance) ||
    (person !== undefined && typeof person !== 'string')
  )
    return invalid()
  const save = subtitleAppearanceSet({
    person: person ?? owner.person,
    appearance,
  })
  return result(await engine.run(save, { owner: owner.person }))
}

/** Save only the current show's language for the authenticated chooser. */
async function saveAnimeVoice(
  engine: Engine,
  person: string,
  body: Record<string, unknown>,
  options?: { owner?: string; borrowed?: string },
) {
  const { film, language } = body
  if (
    person !== body.person ||
    typeof film !== 'string' ||
    typeof language !== 'string'
  )
    return invalid()
  const current = await engine.run(audioProfile({ person }), options)
  if (current.exitCode !== 0) return result(current)
  const { profile } = current.output
  if (!profile.animeAudio) return invalid()
  const animeVoices = { ...profile.animeVoices, [film]: language }
  const saved = await engine.run(
    audioProfileSet({ person, profile: { ...profile, animeVoices } }),
    options,
  )
  return saved.exitCode === 0 ? response({ ok: true }) : result(saved)
}

/** What a signed-in browser asks for itself, as a device would. */
const PERSONAL_PLAY: Readonly<
  Record<
    string,
    (
      engine: Engine,
      token: null,
      body: Record<string, unknown>,
      owner: Owner,
      asking: Request,
    ) => Promise<Response>
  >
> = {
  baixar: pairedDownload,
  resolver: resolvePlayback,
  conferir: checkPlayback,
  legendas: subtitlesPlayback,
  conversao: conversionPlayback,
  remover: personalDismiss,
  aparencia: personalAppearance,
  'audio-anime': (engine, _, body, owner) =>
    saveAnimeVoice(engine, owner.person, body, { owner: owner.person }),
  'termos-reproducao': acceptTerms,
}

/** What a signed-in browser, or a shared profile, asks for itself: `PERSONAL_PLAY`'s actions and the ones `personalPlayback` answers on its own. */
const PERSONAL_ACTIONS: ReadonlySet<string> = new Set([
  'continuar',
  'desfecho',
  'posicao',
  'assistida',
  ...Object.keys(PERSONAL_PLAY),
])

const personalAction = (action: string) => PERSONAL_ACTIONS.has(action)

type Handoffs = ReturnType<typeof tvPairing>['handoffs']

/** Continuar no app (#2571) from her own browser: bound to her profile in a Casa she can see. */
async function ownHandoff(
  engine: Engine,
  body: Record<string, unknown>,
  owner: Owner,
  handoffs: Handoffs,
) {
  const place = readPlace(body)
  const { household } = body
  if (!place || !validId(household, /^[a-z0-9-]+$/)) return invalid()
  const person = owner.person
  const check = tvPosition(
    { household },
    [person],
    place.film,
    undefined,
    undefined,
    handoffTarget(place),
  )
  const allowed = await engine.run(check, { owner: person })
  if (allowed.exitCode !== 0) return result(allowed)
  return handoffs.issue({ household, person }, place)
}

/** The same from a Casa browser, for the profile that chose what it plays. */
function sharedHandoff(
  entry: SharedSession,
  body: Record<string, unknown>,
  { film, session, attendees }: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  const place = readPlace(body)
  if (!place || place.film !== film) return invalid()
  const person = entry.groups.get(session)?.chooser ?? attendees[0]!
  const { household } = entry.access
  return pairing.handoffs.issue({ household, person }, place)
}

/** The Finder app takes a continuation once, on this device's Casa and the profile she
 * confirmed, after her access to the title is read again. */
async function takeHandoff(
  request: Request,
  engine: Engine,
  exchange: ReturnType<typeof tvPairing>,
  token: string,
) {
  const body: unknown = await request.json().catch(() => null)
  if (!object(body) || typeof body.person !== 'string') return invalid()
  const roster = await engine.run(tvProfiles(token))
  if (roster.exitCode !== 0) return result(roster)
  const { person } = body
  const binding = { household: roster.output.household, person }
  return exchange.handoffs.take(body.handoff, binding, async (place) => {
    const check = tvPosition(
      token,
      [person],
      place.film,
      undefined,
      undefined,
      handoffTarget(place),
    )
    const allowed = await engine.run(check)
    if (allowed.exitCode === 0) return null
    const { code, reason } = allowed.output.error
    // Out of the Casa, or the Episode is gone: the device stays paired. A locked
    // profile asks for its PIN, an unpaired device pairs again, as anywhere else.
    return reason !== 'profile_locked' &&
      ['invalid_usage', 'unknown_target'].includes(code)
      ? response({ error: 'revoked' }, 403)
      : result(allowed)
  })
}

/** The personal actions that answer without a playback source: her account, and her place. */
const PERSONAL_OWN = new Map<
  string,
  (
    engine: Engine,
    body: Record<string, unknown>,
    owner: Owner,
    handoffs: Handoffs,
  ) => Promise<Response>
>([
  ['continuar', ownHandoff],
  [
    'desfecho',
    (engine, body, { person }) => outcomeAnswer(engine, body, person),
  ],
])

async function personalPlayback(
  engine: Engine,
  action: string,
  body: Record<string, unknown>,
  owner: Owner,
  handoffs: Handoffs,
  asking: Request,
) {
  const own = PERSONAL_OWN.get(action)
  if (own) return own(engine, body, owner, handoffs)
  const play = Object.hasOwn(PERSONAL_PLAY, action)
    ? PERSONAL_PLAY[action]
    : undefined
  if (play) return play(engine, null, body, owner, asking)
  const target = playbackTarget(body)
  if (!target || !(await personalSource(engine, owner, target, body)))
    return invalid()
  const { season, episode, viewers, day } = body
  const { household, film } = target
  if (action === 'assistida')
    return season !== undefined || episode !== undefined
      ? watchEpisode(engine, body, owner, target)
      : personalWatch(engine, household, film, owner, viewers, day)
  const from = playedFrom(personViewer(owner.person), asking)
  return reportPosition(engine, { household }, body, from, owner)
}

const validCheckpoint = (id: unknown): id is string | undefined =>
  id === undefined || validId(id, /^[a-f0-9-]{36}$/)

async function personalWatch(
  engine: Engine,
  household: string,
  film: string,
  owner: Owner,
  viewers: unknown,
  day: unknown,
) {
  if (
    !soleViewer(viewers, owner) ||
    (day !== undefined && typeof day !== 'string')
  )
    return invalid()
  const watch = tvWatched({ household }, film, viewers, day)
  return result(await engine.run(watch, { owner: owner.person }))
}

async function deviceLogin(request: Request, engine: Engine) {
  const client = clientNetworkHash(request)
  if (entryWaits(client)) return response({ error: 'busy' }, 429)
  const body: unknown = await request.json().catch(() => null)
  if (
    !object(body) ||
    typeof body.identifier !== 'string' ||
    typeof body.password !== 'string'
  )
    return invalid()
  const login = await engine.run(
    signInHousehold(body.identifier, body.password),
  )
  // As in `signInBrowser`: checked again, and no await until it is counted.
  if (entryWaits(client)) return response({ error: 'busy' }, 429)
  if (login.exitCode !== 0) {
    if (login.output.error.code !== 'invalid_usage') return result(login)
    attempts.wrong(client, Date.now())
    return response({ error: 'unauthorized' }, 401)
  }
  entries.count(client, Date.now())
  return result(
    await engine.run(
      pairSignedIn(
        login.output,
        request.headers.get('x-finder-device') === 'android-tv',
        installationOf(request),
      ),
    ),
  )
}

/** The Casa's link in the app (#3206). Only the app asks: a page always
 * says where it is from, and a browser enters by `/api/casa`. */
async function deviceLink(request: Request, action: string, engine: Engine) {
  const { answerDeviceLink, isHouseholdLinkAction } =
    await import('./household-share')
  if (
    !isHouseholdLinkAction(action) ||
    ['origin', 'cookie', 'authorization'].some((name) =>
      request.headers.has(name),
    )
  )
    return forbidden()
  const { status, body } = await answerDeviceLink({
    engine,
    action,
    body: await request.json().catch(() => null),
    client: clientNetworkHash(request),
    device: {
      target: request.headers.get('x-finder-device') === 'android-tv',
      installation: installationOf(request),
    },
    passwords: attempts,
    entries,
  })
  return response(body, status)
}

export async function tvRequest(
  request: Request,
  action: string,
  engine: Engine,
  exchange: ReturnType<typeof tvPairing>,
  origin: string | undefined,
  owner?: Owner | null,
) {
  // It gave a paired TV its Casa's debrid key (#3446); no key leaves the server.
  if (action === 'debrid') return response({ error: 'retired' }, 410)
  if (isTooLong(request, action)) return invalid()
  if (request.method !== (action === 'perfis' ? 'GET' : 'POST'))
    return response({ error: 'method' }, 405)
  if (action === 'aprovar')
    return origin && request.headers.get('origin') === origin
      ? exchange.admin.approve(request, engine, owner)
      : forbidden()
  if (action === 'entrar') return deviceLogin(request, engine)
  if (action.startsWith('casa-')) return deviceLink(request, action, engine)
  if (action === 'codigo')
    return origin
      ? exchange.start(
          origin,
          clientIpHash(request),
          request.headers.get('x-finder-device'),
          installationOf(request),
          isWebTv(request)
            ? webTvName(request.headers.get('user-agent'))
            : undefined,
        )
      : response({ error: 'unavailable' }, 503)
  if (
    (action === 'impressao' || personalAction(action)) &&
    owner &&
    !request.headers.has('authorization')
  ) {
    if (!origin || request.headers.get('origin') !== origin)
      return response({ error: 'forbidden' }, 403)
    const body: unknown = await request.json().catch(() => null)
    if (!object(body)) return invalid()
    // Cast (including its search ahead) and paired devices never enter here.
    const signed = {
      ...owner,
      [playbackAccount]:
        owner.borrowed || owner.casa ? undefined : requestAccount(),
    }
    return action === 'impressao'
      ? personalFingerprint(engine, body, owner)
      : personalPlayback(
          engine,
          action,
          body,
          signed,
          exchange.handoffs,
          request,
        )
  }
  return deviceRequest(request, action, engine, exchange)
}

function deviceBearer(action: string, token: string) {
  if (
    action === 'desbloquear' &&
    /^local\.[a-f0-9]{16}\.[\w-]{43}$/.test(token)
  )
    return true
  return /^[a-z0-9-]+\.[\w-]{43}(?:\.[\w-]{56})*$/.test(token)
}

async function departedRequest(
  request: Request,
  action: string,
  engine: Engine,
  delivery: ReturnType<typeof viewingGrants>,
  token: string,
) {
  const grant = delivery.open(token)
  if (!grant) return response({}, 401)
  if (action === 'sair' && grant.person === undefined)
    return result(await engine.run(signOutDevice(grant.token)))
  if (action !== 'sincronizar' || !grant.person) return forbidden()
  const body: unknown = await request.json().catch(() => null)
  if (!object(body) || !delivery.matches(grant, body)) return forbidden()
  return PLAY.sincronizar!(engine, grant.token, body, undefined, request)
}

async function deviceProfiles(
  request: Request,
  engine: Engine,
  delivery: ReturnType<typeof viewingGrants>,
  token: string,
) {
  // The day of its last use (#3204). A write that fails takes nothing from
  // who is opening the app; a revoked token is refused right below.
  await engine.run(openDevice(token, installationOf(request)))
  const roster = await engine.run(tvProfiles(token))
  if (roster.exitCode !== 0 || !request.headers.has('x-finder-delivery'))
    return result(roster)
  const { profiles } = roster.output
  return response({
    ...roster.output,
    departure: delivery.issue(token),
    profiles: profiles.map((profile) =>
      profile.locked
        ? profile
        : {
            ...profile,
            delivery: delivery.issue(token, profile.person, profile.membership),
          },
    ),
  })
}

/** The phones and browsers a TV remembers (#3035), for its live connection:
 * reads them, or remembers or forgets one first. */
async function remotes(engine: Engine, token: string, body: unknown) {
  if (!object(body)) return invalid()
  const { remember, forget } = body
  if (typeof forget === 'string')
    return result(await engine.run(forgetRemote(token, forget)))
  if (remember === undefined)
    return result(await forgetSignedOut(engine, token))
  if (
    !object(remember) ||
    typeof remember.phone !== 'string' ||
    typeof remember.person !== 'string'
  )
    return invalid()
  return result(
    await engine.run(rememberRemote(token, remember.phone, remember.person)),
  )
}

/** What the TV remembers, without the browsers that signed out of the site or
 * left the Casa: a
 * phone's grant leaves the Casa with it, and a login is not there. */
async function forgetSignedOut(engine: Engine, token: string) {
  const saved = await engine.run(tvRemotes(token))
  if (saved.exitCode !== 0) return saved
  const browsers = saved.output.remotes.filter(({ id }) => isBrowserRemote(id))
  if (browsers.length === 0) return saved
  const { household } = saved.output
  const stands = await Promise.all(
    browsers.map(({ id }) => remoteStands(id, household)),
  )
  const gone = browsers.filter((_, index) => !stands[index])
  if (gone.length === 0) return saved
  const forgotten = await Promise.all(
    gone.map(({ id }) => engine.run(forgetRemote(token, id))),
  )
  return (
    forgotten.find(({ exitCode }) => exitCode !== 0) ??
    (await engine.run(tvRemotes(token)))
  )
}

/** What the guide reads (#4028): none when the engine cannot say, and every
 * kind of TV is then "em teste". */
export const appProvenTvKinds = async (): Promise<TestedTvKind[]> =>
  valueOrCode('proven TV kinds', await appEngine().run(provenTvKinds)) ?? []

/** How a file opened, or a player's word that a title played whole on its kind
 * of TV. */
async function outcomeOrProof(engine: Engine, body: unknown, source: string) {
  if (typeof body !== 'object' || body === null || !('finished' in body))
    return outcomeAnswer(engine, body, source)
  const proof = await engine.run(proveTvKind(body.finished))
  return proof.exitCode === 0
    ? new Response(null, { status: 204 })
    : result(proof)
}

/** The device actions that need nothing but the bearer, the Casa's profiles or its place. */
const DEVICE_ANSWERS = new Map<
  string,
  (
    request: Request,
    engine: Engine,
    exchange: ReturnType<typeof tvPairing>,
    token: string,
  ) => Promise<Response>
>([
  [
    'sair',
    async (_, engine, __, token) =>
      result(await engine.run(signOutDevice(token))),
  ],
  [
    'perfis',
    (request, engine, { delivery }, token) =>
      deviceProfiles(request, engine, delivery, token),
  ],
  [
    'controles',
    async (request, engine, __, token) =>
      remotes(engine, token, await request.json().catch(() => null)),
  ],
  ['retomar', takeHandoff],
  [
    'desfecho',
    async (request, engine, __, token) => {
      const paired = await engine.run(tvProfiles(token))
      if (paired.exitCode !== 0) return result(paired)
      const body: unknown = await request.json().catch(() => null)
      return outcomeOrProof(engine, body, devicePlayer(token))
    },
  ],
])

async function deviceRequest(
  request: Request,
  action: string,
  engine: Engine,
  exchange: ReturnType<typeof tvPairing>,
) {
  const token = /^Bearer ([\w.-]+)$/i.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]
  if (!token) return response({ error: 'unauthorized' }, 401)
  if (action === 'token') return exchange.poll(token, isWebTv(request))
  if (token.startsWith('delivery.v1.'))
    return departedRequest(request, action, engine, exchange.delivery, token)
  if (!deviceBearer(action, token))
    return response({ error: 'unauthorized' }, 401)
  const answer = DEVICE_ANSWERS.get(action)
  if (answer) return answer(request, engine, exchange, token)
  return deviceCommand(request, action, engine, exchange.admin, token)
}

async function deviceCommand(
  request: Request,
  action: string,
  engine: Engine,
  admin: ReturnType<typeof tvPairing>['admin'],
  token: string,
) {
  const body: unknown = ['administrar', 'importar'].includes(action)
    ? await importBody(request)
    : await request.json().catch(() => null)
  if (action === 'nome' && object(body) && typeof body.name === 'string')
    return result(
      await engine.run(nameDevice(token, body.name, body.initial === true)),
    )
  if (action === 'administrar' && object(body))
    return body.action === 'home'
      ? deviceHome(engine, token)
      : admin.run(engine, token, body)
  if (action === 'desbloquear' && object(body))
    return checkPin(engine, token, body.person, body.pin, request).then(
      (value) =>
        typeof value === 'string'
          ? response(value ? { unlock: value } : { confirmed: true })
          : value,
    )
  const named = readBy(engine, body)
  if (!object(body) || body.serverTime !== true)
    return play(named, action, token, body, request)
  // The app reads no header (#4867).
  const { serverTime: _, serverWait, ...asked } = body
  return withServerMs(
    await play(named, action, token, asked, request),
    // An app from before #5288 would leave the wait in the page.
    serverWait === true,
  )
}

/** `engine` with the titles said by the names of the profile the device has
 * open (#4187): its token is the Casa's, who reads none. */
function readBy(engine: Engine, body: unknown): Engine {
  const person = object(body) ? body.person : undefined
  if (typeof person !== 'string') return engine
  return {
    ...engine,
    run: (effect, options) =>
      engine.run(effect, { reader: person, ...options }),
  }
}

const castPlay =
  (request: Request, action: string) =>
  (body: Record<string, unknown>, owner: Owner, signal = request.signal) =>
    personalPlayback(
      appEngine(),
      action,
      body,
      owner,
      pairing.handoffs,
      // Its body was read, which a copy of the request itself would not allow.
      new Request(request.url, { headers: request.headers, signal }),
    )

/** Whether a page of this site posted it, and no device. */
const postedHere = (request: Request, origin: string | undefined) =>
  origin !== undefined &&
  request.headers.get('origin') === origin &&
  request.method === 'POST' &&
  !request.headers.has('authorization')

/** What a TV remembers of the browser that asks, once it may control one of
 * that Casa. */
async function browserControl(request: Request) {
  const { owner, origin } = await actingIdentity(request)
  const id = owner && authFromEnvironment().browserRemote(request)
  if (!id || !postedHere(request, origin)) return response({}, 403)
  const body: unknown = await request.json().catch(() => null)
  if (
    !object(body) ||
    typeof body.household !== 'string' ||
    owner.person !== body.person
  )
    return invalid()
  return (await controlsIn(request, body.household, owner.person))
    ? response({ id })
    : response({}, 403)
}

/** Whether `person`, whose profile is open, controls the TVs of `household`.
 * One that someone else opened does in the Casa it was opened in, and not in
 * another its Pessoa is in. */
async function controlsIn(request: Request, household: string, person: string) {
  const session = await currentProfile(request)
  if (
    session.state !== 'active' ||
    (session.borrowed && session.household !== household)
  )
    return false
  const casa = await appEngine().run(readHousehold({ household }), {
    owner: person,
  })
  return casa.exitCode === 0 && casa.output.members.includes(person)
}

export async function mayReadInline(request: Request, household: string) {
  const shared = sharedSession(request)
  if (shared)
    return (
      shared.access.household === household &&
      (await browserProfiles(shared)).exitCode === 0
    )
  const session = await currentProfile(request)
  return (
    session.state === 'active' &&
    controlsIn(request, household, session.actor.person)
  )
}

export async function serveTv(request: Request, action: string) {
  if (isWebTv(request)) {
    const { APP_ORIGIN: site } = serverEnv()
    return serveWebTv(request, action, site, (asked) =>
      tvRequest(asked, action, appLinkEngine(), pairing, site),
    )
  }
  if (isTooLong(request, action)) return invalid()
  if (isCastReceiver(request))
    return serveCastReceiver(request, action, {
      casas: castCasas,
      play:
        action === 'desfecho'
          ? (body, { person }) => outcomeOrProof(appEngine(), body, person)
          : castPlay(request, action === 'receber' ? 'posicao' : action),
    })
  if (action === 'transmissao')
    return serveCastSender(request, {
      casas: castCasas,
      ahead: { place: castPlay(request, 'posicao'), resolve: resolveAhead },
    })
  if (action === 'administrar')
    return tvRequest(request, action, appEngine(), pairing, undefined)
  if (action === 'controle') return browserControl(request)
  if (
    (action === 'aprovar' ||
      action === 'impressao' ||
      personalAction(action)) &&
    !request.headers.has('authorization')
  ) {
    // A device gets what outlives the profile: from her own sign-in.
    const who = action === 'aprovar' ? identity : actingIdentity
    const { owner, origin } = await who(request)
    return tvRequest(request, action, appEngine(), pairing, origin, owner)
  }
  const origin = action === 'codigo' ? serverEnv().APP_ORIGIN : undefined
  return tvRequest(request, action, appLinkEngine(), pairing, origin)
}

// Shared browser sessions (#1845).
const attempts = attemptLimit({ max: 10, windowMs: 60_000, waitMs: 60_000 })
/** Entries that worked, by the password or the link. */
const entries = requestLimit({ max: 20, windowMs: 60_000, waitMs: 60_000 })
/** Whether `client` waits before the identifier and the password, on the site
 * and on a device. */
const entryWaits = (client: string) =>
  attempts.waiting(client, Date.now()) || entries.waiting(client, Date.now())
const sharedLifetime = 86400
type StoredGroup = NonNullable<Awaited<ReturnType<typeof openGroup>>>
// A single authorized home per live browser session. Never serialize this
// into a cookie, service worker response or shared HTTP cache.
type SharedSession = {
  savedHome?: {
    scope: string
    value: NonNullable<Awaited<ReturnType<typeof homeShelves>>>
  }
  access: BrowserAccess & { proofs: Map<string, string> }
  pages?: CasaPages
  primary?: string
  /** The last group whose Início it had made ahead (#4902). */
  ahead?: string
  discovery?: { attendees: string[]; session: string }
  expires: number
  hash: string
  opening: string
  playing: Map<string, string>
  groups: Map<string, StoredGroup>
}
const sessions = browserSessions<SharedSession>()

const sharedSession = (request: Request) =>
  (browserOf(request) as SharedSession | undefined) ?? null

async function openGroup(
  access: BrowserAccess,
  attendees: string[],
  query: string | null,
  /** Her rows as they were made ahead, for the first page. */
  { chooser, rows }: { chooser: string; rows: SharedRows | null },
) {
  const explore = query ?? undefined
  const filters = Object.fromEntries(new URLSearchParams(explore))
  if (
    explore !== undefined &&
    (filters.grupo !== attendees.slice(1).join(',') ||
      groupKind(filters) === 'serie')
  )
    return null
  const options =
    explore === undefined
      ? {}
      : groupOptions(
          discoverySearch(filters),
          attendees[0]!,
          filters.visto !== 'todos',
        )
  const opened = valueOrCode(
    'tvSession',
    await appEngine().run(tvSession(access, attendees, options)),
  )
  if (!opened) return null
  // Her next choice drops the PINs of this one.
  const proofs = new Map(access.proofs)
  remakeBehind(appEngine(), { ...access, proofs }, { attendees, chooser })
  return { ...opened, attendees, explore, chooser, rows }
}

// POST once. Back, reload and preloading the resulting GET never open another Session.
async function chooseProfiles(request: Request) {
  const entry = sharedSession(request)
  if (!entry) return sharedRedirect('/perfis')
  const form = await request.formData().catch(() => null)
  if (!form) return sharedRedirect('/perfis?erro=perfis')
  return chooseGroup(entry, form)
}

/** Início of the group on her picker, made as a TV's is (#4902). It picks
 * nobody. */
async function prepareProfiles(request: Request) {
  const entry = sharedSession(request)
  if (!entry) return response({ error: 'unauthorized' }, 401)
  const asked: unknown = await request.json().catch(() => null)
  const home = askedAhead(asked)
  if (!home) return invalid()
  const { attendees, chooser } = home
  const { access, primary, hash } = entry
  entry.ahead = groupKey(attendees, chooser)
  // Another choice drops the PINs of this one: they are due again for it.
  const proofs =
    primary === attendees.join(',') ? access.proofs : new Map<string, string>()
  return prepareGroupHome(appEngine(), { ...access, proofs }, hash, home)
}

async function chooseGroup(entry: SharedSession, form: FormData) {
  const people = form.getAll('pessoa')
  if (!strings(people) || !people.length)
    return sharedRedirect('/perfis?erro=perfis')
  if (people.length === 1)
    return sharedRedirect('/perfis?pessoa=' + encodeURIComponent(people[0]!))
  const chooser = groupChooser(form, people)
  if (!chooser) return sharedRedirect('/perfis?erro=perfis')
  return filteredGroup(entry, people, form, chooser)
}

function groupChooser(form: FormData, people: string[]) {
  const chooser = form.get('escolha')
  return typeof chooser === 'string' && people.includes(chooser)
    ? chooser
    : null
}

async function filteredGroup(
  entry: SharedSession,
  people: string[],
  form: FormData,
  chooser: string,
) {
  const explore = form.get('explorar')
  if (
    explore !== null &&
    (typeof explore !== 'string' || explore.length > 8000)
  )
    return sharedRedirect('/perfis?erro=perfis')
  const primary = people.join(',')
  selectProfiles(entry, primary)
  const profiles = await browserProfiles(entry)
  const viewers =
    profiles.exitCode === 0 &&
    selectedProfiles(people, profiles.output.profiles)
  if (!viewers) return sharedRedirect('/perfis?erro=perfis')
  if (viewers.some((p) => p.locked)) {
    return sharedRedirect(profilePath(primary, explore, null, chooser))
  }
  const rows = await rowsAhead(entry, people, explore, chooser)
  const group = await openGroup(entry.access, people, explore, {
    chooser,
    rows,
  })
  if (!group) return sharedRedirect('/perfis?erro=perfis')
  return storeGroup(entry, group)
}

/** The rows made ahead for the group she goes in with. The Sessão changes what
 * they read, so they are taken before it opens: the page shows them and reads
 * them again. */
async function rowsAhead(
  entry: SharedSession,
  people: string[],
  explore: string | null,
  chooser: string,
) {
  const made = explore === null && entry.ahead === groupKey(people, chooser)
  delete entry.ahead
  return made ? sharedRows(entry.access, chooser, people) : null
}

function storeGroup(entry: SharedSession, group: StoredGroup) {
  const oldest = entry.groups.keys().next().value
  if (oldest && entry.groups.size >= 8) {
    entry.groups.delete(oldest)
    entry.playing.delete('group:' + oldest)
  }
  entry.groups.set(group.session, group)
  return sharedRedirect(groupPath(group))
}

function groupPath(group: StoredGroup) {
  const params = new URLSearchParams({ sessao: group.session })
  if (group.explore !== undefined) {
    params.set('pessoa', group.attendees[0]!)
    params.set('explorar', group.explore)
  }
  return '/perfis?' + params
}

function sharedRedirect(location: string, token?: string, secure = false) {
  const headers = new Headers({
    location,
    'cache-control': 'private, no-store',
  })
  if (token !== undefined) giveCookies(headers, token, secure)
  return new Response(null, { status: 303, headers })
}

/** The Casa's cookie, and the one of this opening of the browser. */
function giveCookies(headers: Headers, token: string, secure: boolean) {
  headers.append('set-cookie', browserCookie(token, secure))
  const entry = sessions.get(token)
  if (entry) headers.append('set-cookie', openingCookie(entry, secure))
}

const browserCookie = (token: string, secure: boolean) =>
  `${cookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? sharedLifetime : 0}${secure ? '; Secure' : ''}`

/** The actions of `/api/casa/` that take her own sign-in (#3677): what they
 * set outlives the profile. The others are a shared browser's, or anyone's by
 * the link: they only ask whether someone is signed in. */
const OWN_HOUSEHOLD_ACTIONS: ReadonlySet<string> = new Set([
  'pin',
  'salvar',
  'senha',
  'compartilhar',
  'cancelar',
])

/** Who asks `action`. The Casa's own page (#3679) names whom each of its
 * writes is of, with whatever profile open: nobody is signed in there. */
async function casaIdentity(request: Request, action: string) {
  if (OWN_HOUSEHOLD_ACTIONS.has(action)) return identity(request)
  return fromCasaBrowser(request)
    ? { owner: null, origin: serverEnv().APP_ORIGIN }
    : actingIdentity(request)
}

/** What "Quem vai assistir?" asks for in a Casa's browser. */
const PICKER_ACTIONS = new Map([
  ['escolher', chooseProfiles],
  ['preparar', prepareProfiles],
])

export async function serveHouseholdLogin(request: Request, action: string) {
  const { owner, origin } = await casaIdentity(request, action)
  if (
    !origin ||
    request.headers.get('origin') !== origin ||
    request.headers.has('authorization')
  )
    return forbidden()
  if (isHouseholdShareAction(action))
    return serveShare(request, action, owner, origin)
  const secure = origin.startsWith('https:')
  const previous = readCookie(request, cookie)
  if (action === 'sair') {
    if (previous) sessions.delete(previous)
    return sharedRedirect('/entrar', '', secure)
  }
  if (!owner && (action === 'sessao-contar' || personalAction(action)))
    return sharedPlayback(request, action)
  const pick = owner ? undefined : PICKER_ACTIONS.get(action)
  if (pick) return pick(request)
  if (!owner && action === 'trocar')
    return provenHere(request, await changeProfile(request), { secure })
  if (action === 'pin' || action === 'desbloquear')
    return provenHere(request, await profileAction(request, action, owner), {
      secure,
    })
  if (action === 'salvar' ? !owner : action !== 'entrar' || owner)
    return forbidden()
  const form = await request.formData().catch(() => null)
  const identifier = form?.get('identificador')
  const password = form?.get('senha')
  if (typeof identifier !== 'string' || typeof password !== 'string')
    return new Response(null, { status: 400 })
  if (owner) {
    const household = form?.get('casa')
    if (typeof household !== 'string' || !/^[a-z0-9-]+$/.test(household))
      return new Response(null, { status: 400 })
    const saved = await appEngine().run(
      setHouseholdLogin(household, identifier, password),
      { owner: owner.person },
    )
    if (saved.exitCode === 0) accessChanged(household)
    return sharedRedirect(
      householdTechnicalPath(household) +
        (saved.exitCode === 0 ? '&feito=acesso' : '&erro=acesso'),
    )
  }
  return signInBrowser(request, identifier, password, {
    secure,
    previous,
    back: tvBack(form?.get('voltar')),
  })
}

async function signInBrowser(
  request: Request,
  identifier: string,
  password: string,
  {
    secure,
    previous,
    back,
  }: {
    secure: boolean
    previous: ReturnType<typeof readCookie>
    /** The TV's page she came from (#4068). */
    back: string | undefined
  },
) {
  const client = clientNetworkHash(request)
  const refusedFor = (why: 'limite' | 'entrada') =>
    sharedRedirect(
      `/perfis?erro=${why}${back ? `&voltar=${encodeURIComponent(back)}` : ''}`,
    )
  if (entryWaits(client)) return refusedFor('limite')
  const result = await appEngine().run(signInHousehold(identifier, password))
  // Others of hers were answered while this one was checked. No await from
  // here on, so the counts below are the ones just read.
  if (entryWaits(client)) return refusedFor('limite')
  if (result.exitCode !== 0) {
    if (result.output.error.code === 'invalid_usage')
      attempts.wrong(client, Date.now())
    return refusedFor('entrada')
  }
  entries.count(client, Date.now())
  if (previous) sessions.delete(previous)
  return sharedRedirect('/perfis', startSession(result.output, back), secure)
}

/** Entrar na Casa (#3205): its answer, and the Casa opened in this browser by
 * its link, in place of the one it had. */
async function serveShare(
  request: Request,
  action: HouseholdShareAction,
  owner: Owner | null,
  origin: string,
) {
  const client = clientNetworkHash(request)
  const busy = () =>
    action === 'aceitar' && entries.waiting(client, Date.now())
      ? response({ error: 'busy' }, 429)
      : null
  const early = busy()
  if (early) return early
  const [{ answerHouseholdShare, linkEnded }, asked] = await Promise.all([
    import('./household-share'),
    request.json().catch((): unknown => null),
  ])
  const { status, body, access } = await answerHouseholdShare({
    engine: appEngine(),
    action,
    body: asked,
    owner,
    origin,
    client,
    open: sharedSession(request)?.access.household,
  })
  const answered = response(body, status)
  if (!access) return answered
  // As in `signInBrowser`: checked again, and no await until it is counted.
  const late = busy()
  if (late) return late
  entries.count(client, Date.now())
  const token = startSession(access)
  // Read once more with the session there: one cancelled before it is over.
  const ended = await linkEnded(appEngine(), asked)
  if (ended) {
    sessions.delete(token)
    return response(ended.body, ended.status)
  }
  const previous = readCookie(request, cookie)
  if (previous) sessions.delete(previous)
  giveCookies(answered.headers, token, origin.startsWith('https:'))
  return answered
}

function startSession(access: HouseholdAccess, back?: string) {
  const now = Date.now()
  for (const [id, entry] of sessions)
    if (entry.expires <= now) sessions.delete(id)
  makeRoom(sessions, access.household, { each: 128, all: 4096 })
  const token = randomBytes(32).toString('base64url')
  sessions.set(token, {
    access: { ...access, browser: token, proofs: new Map() },
    groups: new Map(),
    playing: new Map(),
    expires: now + sharedLifetime * 1000,
    hash: tokenHash(token),
    opening: newOpening(),
    ...backTo(back),
  })
  return token
}

function selectedProfiles<T extends { person: string }>(
  attendees: string[],
  roster: readonly T[],
) {
  if (new Set(attendees).size !== attendees.length) return null
  const byId = new Map(roster.map((profile) => [profile.person, profile]))
  const viewers: T[] = []
  for (const id of attendees) {
    const profile = byId.get(id)
    if (!profile) return null
    viewers.push(profile)
  }
  return viewers
}

function browserProfiles({ access }: SharedSession) {
  return appEngine().run(sharedProfiles(access, [...access.proofs.values()]))
}

/** Who was watching on a Casa's browser or device, for a Relatório de falha. */
export type ReportViewers = {
  /** The ones the report may name: none unless every one is of this Casa and
   * unlocked here. */
  watchers: string[]
  /** Whose switches must all be on (#2923): hers though she is locked, and
   * everyone's when nobody is named, since any of them may be there. None can
   * say for someone who is not of this Casa. */
  asked: string[] | null
}

function reportViewers(
  people: string[],
  roster: readonly { person: string; locked?: boolean }[],
): ReportViewers {
  const known = selectedProfiles(people, roster)
  const asked = people.length > 0 ? known : roster
  return {
    watchers: known?.some((p) => p.locked === true) === false ? people : [],
    asked: asked && asked.map((p) => p.person),
  }
}

/** Who was watching on a Casa's browser (#2924), among the slugs it says:
 * null for a browser with no Casa, `unknown` when its session is gone or the
 * engine cannot say. */
export async function householdViewers(
  request: Request,
  people: string[],
): Promise<ReportViewers | 'unknown' | null> {
  if (!readCookie(request, cookie)) return null
  const entry = sharedSession(request)
  const roster = entry && (await browserProfiles(entry))
  return roster?.exitCode === 0
    ? reportViewers(people, roster.output.profiles)
    : 'unknown'
}

/** The device a Casa's token is of, for a Relatório de falha of the app
 * (#2930), and who was watching among the slugs it says. The refusal is never
 * a 401 or a 410: either would unpair the device. */
export async function reportingDevice(token: string) {
  if (!deviceBearer('', token)) return forbidden()
  const paired = await appEngine().run(tvProfiles(token))
  if (paired.exitCode !== 0)
    return result(paired).status === 503
      ? response({ error: 'unavailable' }, 503)
      : forbidden()
  const { id, profiles } = paired.output
  return { id, viewers: (people: string[]) => reportViewers(people, profiles) }
}

function selectProfiles(entry: SharedSession, primary: string) {
  if (entry.primary !== primary) {
    delete entry.savedHome
    delete entry.pages
    entry.access.proofs.clear()
    entry.primary = primary
  }
}

function discoveryAttendees(
  group: StoredGroup | undefined,
  person: string,
  others?: string,
) {
  return group?.attendees ?? [person, ...(others?.split(',') ?? [])]
}

async function addonSeries(
  engine: Engine,
  access: BrowserAccess,
  attendees: string[],
  session: string,
  film?: string,
) {
  const household = access.household
  const grant = await engine.run(
    playbackCredential(household, attendees, access, session),
  )
  const enabled = grant.exitCode === 0 && !!grant.output?.plays
  const show =
    enabled && film
      ? await engine.run(showEpisodes({ show: film, viewer: { attendees } }))
      : null
  const items =
    show?.exitCode === 0 ? unambiguousEpisodes(show.output.episodes) : []
  const episodes = items.flatMap((e) =>
    e.season && e.number && e.code
      ? [
          {
            episode: e.episode,
            season: e.season,
            number: e.number,
            code: e.code,
            title: e.title,
            ...(e.hidden && { hidden: e.hidden }),
          },
        ]
      : [],
  )
  return {
    rows: [],
    enabled,
    seasons: Array.from(
      Map.groupBy(episodes, (e) => e.season),
      ([number, episodes]) => ({ number, episodes }),
    ),
  }
}

async function browserSeries(
  engine: Engine,
  access: BrowserAccess,
  attendees: string[],
  session: string,
  film?: string,
) {
  const household = access.household
  if (dynamicSources())
    return addonSeries(engine, access, attendees, session, film)
  const sources = configuredSources()?.filter(
    (s) => positive(s.season) && positive(s.episode),
  )
  const catalog = await engine.run(
    castTitles(
      household,
      attendees,
      access,
      availableTitles(household, sources),
      session,
    ),
  )
  const entries = (catalog.exitCode === 0 ? catalog.output : []).filter(
    ({ item }) => !item?.placeholder,
  )
  const ids = [...new Set(entries.map((e) => e.film))]
  const tiles = await engine.run(filmTileMeta(ids))
  const films = (tiles.exitCode === 0 ? tiles.output : []).map((tile) => ({
    ...tile,
    kind: 'show' as const,
  }))
  const episodes = entries.flatMap(({ film: id, item }) =>
    id === film && item?.season && item.number && item.code
      ? [
          {
            episode: item.episode,
            season: item.season,
            number: item.number,
            code: item.code,
            title: item.title,
            ...(item.hidden && { hidden: item.hidden }),
          },
        ]
      : [],
  )
  const seasons = Array.from(
    Map.groupBy(episodes, (e) => e.season),
    ([number, episodes]) => ({ number, episodes }),
  )
  const rows = films.length
    ? [{ slug: 'series', title: 'Séries disponíveis', films }]
    : []
  return { rows, seasons, enabled: false }
}

function browserFilters(explore: string, group?: StoredGroup) {
  const filters = Object.fromEntries(new URLSearchParams(explore))
  if (!group && filters.grupo && groupKind(filters) !== 'serie') return
  return filters
}

/** Explorar on a shared browser: the page of the filters, with what the
 * chooser left half watched for the cards (#1973). */
async function exploreView<
  C extends Parameters<typeof discovery>[3],
  S extends object,
>(
  entry: SharedSession,
  ask: {
    person: string
    session: string
    explore: string
    chooser: string
    film?: string
  },
  casa: C,
  { group, selection }: { group: StoredGroup | undefined; selection: S },
) {
  const engine = appEngine()
  const picker = { ...casa, selected: null }
  const filters = browserFilters(ask.explore, group)
  if (!filters) return picker
  const page = await discovery(engine, ask.person, filters, casa, {
    stored: group,
  })
  if (page === false) return picker
  if (page && 'locked' in page) return { ...picker, locked: page.locked }
  const ids = discoveryAttendees(group, ask.person, filters.grupo)
  entry.discovery = { attendees: ids, session: ask.session }
  const groupShelf = group !== undefined && group.explore === undefined
  const unfinished = await unfinishedTitles(engine, entry, ask.chooser)
  return {
    ...casa,
    selected: {
      ...selection,
      shelves: [],
      page,
      groupShelf,
      viewerProgress: await browserProgress(
        ask.film,
        ask.chooser,
        page?.films ?? [],
      ),
      home: { unfinished },
    },
  }
}

async function unfinishedTitles(
  engine: Engine,
  entry: SharedSession,
  chooser: string,
) {
  const progress = await engine.run(
    sharedProgress(entry.access, chooser, episodeAvailability()),
    { reader: chooser },
  )
  return progress.exitCode === 0 ? progress.output : []
}

async function browserProgress(
  film: string | undefined,
  person: string,
  titles: readonly BrowserTitle[],
) {
  if (!film || !titles.some((t) => t.id === film && t.kind === 'show')) return
  return readShowProgressView(appEngine(), film, person)
}

type ViewAsk = {
  timeZone?: string
  person: string
  session: string
  explore?: string | undefined
  film?: string | undefined
  mode: 'saved' | 'refresh'
}

/** What `/perfis` shows in this browser, as she goes to it. Whoever it shows,
 * or who chooses in a group, has every page of hers open there too (#3679). */
export async function goToProfiles(request: Request, ask: ViewAsk) {
  const { person, session, explore, film, mode } = ask
  const view = await householdView(
    request,
    person,
    session,
    explore,
    film,
    mode,
    ask.timeZone,
  )
  // A refresh is the page she has open: it opens nobody.
  if (mode !== 'refresh') await openWatched(request, ask, view?.selected)
  return view
}

/** Opens the pages of `chooser`, or closes them when the page shows nobody. */
async function openWatched(
  request: Request,
  { person, session }: ViewAsk,
  selected:
    | { readonly chooser: string; readonly viewers: readonly GroupFace[] }
    | null
    | undefined,
) {
  const entry = sharedSession(request)
  if (!entry) return
  const group = entry.groups.get(session)
  const watching = attendeesOf(group, person).join(',')
  const still = () =>
    sharedSession(request) === entry && entry.primary === watching
  if (selected)
    await openPages(
      appSignedEngine(),
      entry,
      selected.chooser,
      group
        ? { home: groupPath(group), group: selected.viewers.map(groupFace) }
        : { home: profilePath(selected.chooser, null, null, null) },
      still,
    )
  else if (still()) delete entry.pages
}

/** Only what a face draws: every page of the chooser carries it. */
const groupFace = ({ person, name, avatar }: GroupFace) => ({
  person,
  name,
  avatar,
})

const attendeesOf = (group: StoredGroup | undefined, person: string) =>
  group?.attendees ?? person.split(',')

export async function householdView(
  request: Request,
  person: string,
  session: string,
  explore?: string,
  film?: string,
  mode?: 'saved' | 'refresh',
  timeZone?: string,
) {
  const entry = sharedSession(request)
  if (!entry) return null
  const group = entry.groups.get(session)
  const attendees = attendeesOf(group, person)
  if (mode === 'refresh' && entry.primary !== attendees.join(',')) return null
  selectProfiles(entry, attendees.join(','))
  entry.discovery = undefined
  const engine = appEngine()
  const profiles = await browserProfiles(entry)
  const previous = entry.savedHome
  delete entry.savedHome
  if (profiles.exitCode !== 0) return null
  const casa = { ...profiles.output, locked: null }
  const picker = { ...casa, selected: null }
  const viewers = selectedProfiles(attendees, casa.profiles)
  if (!viewers || (session && !group)) return picker
  const locked = viewers.find((p) => p.locked)
  if (locked) return { ...picker, locked }
  if (!group && attendees.length > 1) return picker
  if (group && !(await validGroup(entry, group, viewers, person, explore)))
    return picker
  const chooser = group?.chooser ?? person
  const scope = JSON.stringify([session, chooser, viewers, timeZone])
  if (previous?.scope === scope) entry.savedHome = previous
  const { rows, seasons, enabled } = await browserSeries(
    engine,
    entry.access,
    attendees,
    session,
    film,
  )
  const selection = { viewers, session, chooser, seasons }
  if (explore !== undefined)
    return exploreView(
      entry,
      { person, session, explore, chooser, film },
      casa,
      {
        group,
        selection,
      },
    )
  return homeView(entry, casa, selection, {
    home: { scope, chooser, enabled, group, timeZone },
    rows,
    film,
    useSaved: mode === 'saved' && !film,
  })
}

async function homeView<C extends object, S extends object>(
  entry: SharedSession,
  casa: C,
  selection: S,
  {
    home,
    rows,
    film,
    useSaved,
  }: {
    home: Parameters<typeof sessionHome>[1]
    rows: Awaited<ReturnType<typeof browserSeries>>['rows']
    film?: string
    useSaved: boolean
  },
) {
  const { own, cached } = await sessionHome(entry, home, useSaved)
  if (!own) return null
  const shelves = [...own.shelves, ...rows]
  return {
    ...casa,
    ...(cached && { refreshId: crypto.randomUUID() }),
    selected: {
      ...selection,
      page: undefined,
      shelves,
      home: own.home,
      viewerProgress: await homeProgress(
        film,
        home.chooser,
        shelves,
        own.home.unfinished,
        home.group,
      ),
    },
  }
}

type BrowserTitle = { id: string; kind?: string }

function homeProgress(
  film: string | undefined,
  chooser: string,
  shelves: readonly { films: readonly BrowserTitle[] }[],
  unfinished: readonly BrowserTitle[],
  group: StoredGroup | undefined,
) {
  if (!film) return
  return browserProgress(film, chooser, [
    ...shelves.flatMap((row) => row.films),
    ...unfinished,
    ...(group?.films ?? []),
  ])
}

async function householdTitleAction(
  engine: Engine,
  film: string,
  person: string,
  page: TitlePage,
  action: string,
) {
  if (!page.you) return null
  if (action.startsWith('nota:')) {
    const rating = parseFilmAction({ action: 'nota', rating: action.slice(5) })
    if (rating?.kind !== 'rate') return null
    const current = await engine.run(filmPage({ id: film, viewer: person }), {
      owner: person,
    })
    if (current.exitCode !== 0) return null
    return { ...rating, replaces: current.output.viewer?.rating?.id }
  }
  if (isShowStateAction(action))
    return page.you.showState === undefined
      ? null
      : { kind: 'showState' as const, state: SHOW_STATE_ACTIONS[action] }
  return selectedTitleAction(titleActions(page.you), action)
}

/** Já vi without a Nota, Não vi and its Desfazer, from a card's sheet
 * (#2968): false for any other action. The page read after it says whether
 * it went. */
async function marksSeen(
  engine: Engine,
  by: Acting,
  film: string,
  action: string,
) {
  const { seen, unsee, restore } = CASA_MARKS
  if (action === seen) await writeSeen(engine, by, film)
  else if (action === unsee) await makeUnseenSends(engine).unsee(by, film)
  else if (action === restore) await makeUnseenSends(engine).restore(by, film)
  else return false
  return true
}

function selectedTitleAction(
  actions: NonNullable<TitlePage['you']>['actions'],
  action: string,
) {
  const choice = actions.find(
    (item) =>
      (item.kind === 'unveto' ? item.kind + ':' + item.id : item.kind) ===
      action,
  )
  if (!choice) return null
  if (choice.kind === 'veto')
    return { kind: 'veto' as const, text: 'nunca mais' }
  return choice.kind === 'unveto' ? choice : { kind: choice.kind }
}

/** Only a title in this browser's freshly authorized selection. Related
 * titles are not implicitly part of the selection. */
type TitleSelection = {
  chooser: string
  page?: { films: readonly { id: string }[] } | null
  shelves: readonly { films: readonly { id: string }[] }[]
  home: {
    unfinished?: readonly { id: string }[]
    group?: readonly { id: string }[]
  }
}

export function includesTitle(selected: TitleSelection, film: string) {
  const cards = selected.page?.films ?? [
    ...selected.shelves.flatMap<{ id: string }>((row) => row.films),
    ...(selected.home.group ?? []),
    ...(selected.home.unfinished ?? []),
  ]
  return cards.some((card) => card.id === film)
}

export async function householdTitle(
  selected: TitleSelection | null,
  film?: string,
  action?: string,
) {
  if (!selected || !film || !includesTitle(selected, film)) return null
  const person = selected.chooser
  const engine = appEngine()
  const read = () =>
    titlePage(engine, film, person, {
      log: logEngineError,
      allowed: async (ids) => ids.filter((id) => id === film),
    })
  const page = await read()
  if (!page || page === 'unknown') return null
  if (!action) return page
  const by = { person, name: person, email: '' }
  if (!(await marksSeen(engine, by, film, action))) {
    const choice = await householdTitleAction(
      engine,
      film,
      person,
      page,
      action,
    )
    if (!choice) return null
    const done = await runFilmAction(peopleFromEngine(engine), by, choice, film)
    if (done.exitCode !== 0) return null
  }
  const updated = await read()
  return updated === 'unknown' ? null : updated
}

/** The rows made ahead for `group`, which serve one page and no other. */
function takeRows(group: StoredGroup | undefined, reuse: boolean) {
  if (!group) return null
  const { rows } = group
  group.rows = null
  return reuse ? rows : null
}

async function sessionHome(
  entry: SharedSession,
  {
    scope,
    timeZone,
    chooser,
    enabled,
    group,
  }: {
    scope: string
    timeZone?: string
    chooser: string
    enabled: boolean
    group: StoredGroup | undefined
  },
  reuse: boolean,
) {
  const primary = entry.primary
  if (reuse && entry.savedHome?.scope === scope)
    return { own: entry.savedHome.value, cached: true }
  const ahead = takeRows(group, reuse)
  const read =
    ahead ?? (await sharedRows(entry.access, chooser, group?.attendees))
  const own = await homeShelves(read, chooser, enabled, group, timeZone)
  if (own && entry.primary === primary) entry.savedHome = { scope, value: own }
  return { own, cached: ahead !== null }
}

/** The home's rows (#1953): hers, or in a group the chooser's, with the
 * group's recommendation as its Para você. */
async function homeShelves(
  read: SharedRows | null,
  person: string,
  enabled: boolean,
  group: StoredGroup | undefined,
  timeZone?: string,
) {
  const own =
    read &&
    (await personalRows(read, person, enabled, group?.attendees, timeZone))
  if (!group)
    return (
      own && {
        shelves: own.shelves,
        home: { unfinished: own.unfinished, invite: own.invite },
      }
    )
  const unfinished = own?.unfinished ?? []
  return {
    shelves: own?.shelves ?? [],
    home: { group: group.films, unfinished },
  }
}

type SharedRows = NonNullable<Awaited<ReturnType<typeof sharedRows>>>

/** The rows of `person`, in a group's home with its `attendees`. */
async function sharedRows(
  access: SharedSession['access'],
  person: string,
  attendees?: readonly string[],
) {
  const result = await appEngine().run(
    sharedShelves(
      access,
      person,
      access.proofs.get(person),
      episodeAvailability(),
      attendees,
    ),
    { reader: person },
  )
  // With none, the page goes on without them and asks again.
  return valueOrCode('sharedShelves', result)
}

async function personalRows(
  read: SharedRows,
  person: string,
  enabled: boolean,
  attendees?: readonly string[],
  timeZone?: string,
) {
  const { unfinished } = read
  const { shelves, invite } = await cardedRows(
    appEngine(),
    person,
    read.shelves,
    attendees,
    timeZone,
  )
  return {
    invite,
    shelves: shelves.filter((row) => enabled || row.slug !== 'series'),
    unfinished,
  }
}

async function validGroup(
  entry: SharedSession,
  group: StoredGroup,
  viewers: readonly { person: string }[],
  person: string,
  explore?: string,
) {
  if (!matchesExplore(group, viewers, person, explore)) return false
  const current = await appEngine().run(
    restoreGroup(entry.access, group.session, group.attendees),
  )
  return current.exitCode === 0
}

// A shelf can enter Explore without another POST. A filtered Session
// only serves the exact request that produced its stored films.
function matchesExplore(
  group: StoredGroup,
  viewers: readonly { person: string }[],
  person: string,
  explore?: string,
) {
  if (group.explore !== undefined)
    return person === group.attendees[0] && explore === group.explore
  if (explore === undefined) return true
  return (
    person === viewers[0]!.person &&
    explore === new URLSearchParams(viewerFilters(viewers)).toString()
  )
}

function matchesGroup(
  entry: SharedSession,
  session: string,
  people: Set<string>,
) {
  const group = entry.groups.get(session)
  return (
    group &&
    group.attendees.length === people.size &&
    group.attendees.every((person) => people.has(person))
  )
}

function sharedAudience(entry: SharedSession, body: Record<string, unknown>) {
  const target = playbackTarget(body)
  const { session, attendees } = body
  if (
    target?.household !== entry.access.household ||
    typeof session !== 'string' ||
    !strings(attendees)
  )
    return null
  const people = new Set(attendees)
  if (people.size !== attendees.length) return null
  if (session ? !matchesGroup(entry, session, people) : people.size !== 1)
    return null
  const key = session ? 'group:' + session : 'person:' + attendees[0]
  return { key, session, film: target.film, attendees, people }
}

function sharedSelection(entry: SharedSession, body: Record<string, unknown>) {
  const audience = sharedAudience(entry, body)
  if (!audience) return null
  const episode = positionSelection(body, audience.session)
  if (episode === null) return null
  const binding = JSON.stringify([
    audience.film,
    body.episodeId,
    body.season,
    body.episode,
  ])
  return { ...audience, binding, episode }
}

/** Where the shared browser stopped, bound to what it resolved, or
 * Remover de Continuar assistindo, which needs no playing title. */
function sharedPosition(
  request: Request,
  entry: SharedSession,
  body: Record<string, unknown>,
  selection: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  if (body.dismiss === true) return dismissShared(entry, selection)
  if (entry.playing.get(selection.key) !== selection.binding) return invalid()
  return reportPosition(
    appEngine(),
    entry.access,
    { ...body, chooser: entry.groups.get(selection.session)?.chooser },
    playedFrom(householdViewer(entry.access.household), request),
    undefined,
    selection.session,
  )
}

/** Remover de Continuar assistindo (#1973), for the chooser of the group
 * or the one watching. */
async function dismissShared(
  entry: SharedSession,
  selection: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  const group = entry.groups.get(selection.session)
  const person = group?.chooser ?? selection.attendees[0]!
  return result(
    await appEngine().run(
      dismissPlayback(entry.access, person, selection.film),
    ),
  )
}

// Bind reports to the film or episode resolved by this browser for this selection.
// The Casa cookie never authenticates the personal or device endpoints.
/** The Casa browser's actions on the title it is playing that answer before the watch. */
const SHARED_BOUND = new Map<
  string,
  (
    entry: SharedSession,
    body: Record<string, unknown>,
    selection: NonNullable<ReturnType<typeof sharedSelection>>,
    request: Request,
  ) => Response | Promise<Response>
>([
  ['continuar', sharedHandoff],
  [
    'audio-anime',
    async (entry, body, { session, attendees }) => {
      const person = session ? entry.groups.get(session)?.chooser : attendees[0]
      if (!person || body.person !== person) return invalid()
      const roster = await browserProfiles(entry)
      if (roster.exitCode !== 0) return result(roster)
      if (!roster.output.profiles.some((p) => p.person === person && !p.locked))
        return forbidden()
      return saveAnimeVoice(appEngine(), person, body, { borrowed: person })
    },
  ],
  ['conversao', sharedConversion],
  [
    'legendas',
    (entry, body, { film }, request) =>
      sharedSubtitles(body, film, entry.access.household, request.signal),
  ],
])

/** The ones that look for a source, which answer before anything plays. */
const SHARED_SOURCE = new Map([
  ['resolver', resolveShared],
  ['conferir', checkShared],
])

async function sharedPlayback(request: Request, action: string) {
  const entry = sharedSession(request)
  if (!entry) return response({ error: 'unauthorized' }, 401)
  if (isTooLong(request, action)) return invalid()
  const body: unknown = await request.json().catch(() => null)
  if (!object(body)) return invalid()
  // It says nothing of what this browser plays, not even for whom.
  if (action === 'desfecho' && isStart(body))
    return outcomeAnswer(appEngine(), body, entry.hash)
  if (action === 'baixar') return sharedDownload(entry, body)
  if (action === 'termos-reproducao')
    return acceptTerms(appEngine(), entry.access, {
      ...body,
      household: entry.access.household,
    })
  return playSelection(request, action, entry, body)
}

function playSelection(
  request: Request,
  action: string,
  entry: SharedSession,
  body: Record<string, unknown>,
) {
  const selection = sharedSelection(entry, body)
  if (!selection) return invalid()
  const source = SHARED_SOURCE.get(action)
  if (source) return source(request, entry, body, selection)
  if (action === 'posicao')
    return sharedPosition(request, entry, body, selection)
  // It names no title, and a play that found no source reports too (#3236).
  if (action === 'desfecho') return outcomeAnswer(appEngine(), body, entry.hash)
  if (entry.playing.get(selection.key) !== selection.binding) return invalid()
  const bound = SHARED_BOUND.get(action)
  if (bound) return bound(entry, body, selection, request)
  if (typeof selection.episode === 'object') return invalid()
  if (action === 'sessao-contar') {
    const chooser = entry.groups.get(selection.session)?.chooser
    if (!chooser || chooser !== body.person) return invalid()
    return sessionResponse(appEngine(), body, chooser, entry.access)
  }
  return sharedWatch(entry.access, selection, body)
}

async function sharedWatch(
  access: BrowserAccess,
  { film, session, people }: NonNullable<ReturnType<typeof sharedSelection>>,
  body: Record<string, unknown>,
) {
  const { viewers, day } = body
  if (
    !Array.isArray(viewers) ||
    !viewers.every(viewer) ||
    viewers.length !== people.size ||
    !viewers.every((v) => people.delete(v.person)) ||
    (day !== undefined && typeof day !== 'string')
  )
    return invalid()
  return result(
    await appEngine().run(tvWatched(access, film, viewers, day, session)),
  )
}

/** Why the shared browser may not play the Episode it asks for, if so. */
async function refusedEpisode(
  { access }: SharedSession,
  { attendees, film, episode }: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  if (typeof episode !== 'object') return null
  const check = await appEngine().run(
    tvPosition(access, attendees, film, undefined, undefined, {
      ...episode,
      completed: false,
    }),
  )
  return check.exitCode === 0 ? null : result(check)
}

/** `checkPlayback` with what a play here asks first. Nothing is confirmed as
 * tonight's film, and nothing counts as playing. */
async function checkShared(
  request: Request,
  entry: SharedSession,
  body: Record<string, unknown>,
  selection: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  const { session, attendees } = selection
  const refused = await refusedEpisode(entry, selection)
  if (refused) return refused
  const engine = appEngine()
  if (session) {
    const open = await engine.run(
      restoreGroup(entry.access, session, attendees),
    )
    if (open.exitCode !== 0) return result(open)
  }
  const answer = await checkPlayback(
    engine,
    entry.access,
    body,
    undefined,
    request,
  )
  return sharedSession(request) === entry ? answer : invalid()
}

async function resolveShared(
  request: Request,
  entry: SharedSession,
  body: Record<string, unknown>,
  selection: NonNullable<ReturnType<typeof sharedSelection>>,
) {
  const { key, film, session } = selection
  const engine = appEngine()
  const episode = selection.episode
  const refused = await refusedEpisode(entry, selection)
  if (refused) return refused
  const source = await resolvePlayback(
    engine,
    entry.access,
    body,
    undefined,
    request,
  )
  if (source.status !== 200) return source
  if (sharedSession(request) !== entry) return invalid()
  // A list plays nothing: it confirms no film (#3359), and what plays in
  // another tab goes on (#3241).
  if (listing(body)) return source
  if (session && typeof episode !== 'object') {
    const confirmed = await engine.run(
      tvTonight(entry.access, session, film, selection.attendees),
    )
    if (confirmed.exitCode !== 0) return result(confirmed)
  }
  entry.playing.set(key, selection.binding)
  return source
}

const forbidden = () => new Response(null, { status: 403 })
async function checkPin(
  engine: Engine,
  access: HouseholdAccess | string,
  person: unknown,
  pin: unknown,
  request: Request,
) {
  if (typeof person !== 'string' || typeof pin !== 'string') return invalid()
  const checked = await triedPin(clientNetworkHash(request), () =>
    engine.run(unlockProfile(access, person, pin)),
  )
  if (checked instanceof Response) return checked
  return checked.exitCode === 0 ? checked.output.unlock : result(checked)
}

async function profileAction(
  request: Request,
  action: string,
  owner: Owner | null,
) {
  const form = await request.formData().catch(() => new FormData())
  const person = form.get('pessoa')
  if (!validId(person, /^[a-z0-9-]+$/)) return invalid()
  if (action === 'pin') {
    if (!owner) return forbidden()
    return savePin(request, owner, person, form)
  }
  if (owner) return forbidden()
  return unlockSharedProfile(request, form, person)
}

async function unlockSharedProfile(
  request: Request,
  form: FormData,
  person: string,
) {
  const entered = await enterPin(request, form, person)
  if (!entered) return forbidden()
  const { entry, proof, status, wait } = entered
  const target = unlockTarget(entry, form, person)
  if (!target) return forbidden()
  const { primary, session, chooser, people } = target
  const path = profilePath(primary, form.get('explorar'), session, chooser)
  if (proof === undefined) {
    const query = new URLSearchParams({ erro: PIN_REFUSALS[status] ?? 'pin' })
    if (wait) query.set('espera', String(wait))
    return sharedRedirect(path + '&' + query.toString())
  }
  entry.access.proofs.set(person, proof)
  if (chooser) return filteredGroup(entry, people, form, chooser)
  return sharedRedirect(path)
}

/** The face's menu (#3674) sends a PIN and stays on its page: the address of
 * the profile it opened, or why it did not. Nothing of the profile in use is
 * dropped before the PIN is right. */
async function changeProfile(request: Request) {
  const form = await request.formData().catch(() => new FormData())
  const person = form.get('pessoa')
  if (!validId(person, /^[a-z0-9-]+$/)) return invalid()
  const entered = await enterPin(request, form, person)
  if (!entered) return response({ error: 'unauthorized' }, 401)
  const { entry, proof, status, wait } = entered
  if (proof === undefined)
    return response(
      { error: PIN_REFUSALS[status], ...(wait && { wait }) },
      status,
    )
  selectProfiles(entry, person)
  entry.access.proofs.set(person, proof)
  return response({ href: profilePath(person, null, null, null) })
}

/** The page's word for each refusal of `checkPin`; none is a failure. */
const PIN_REFUSALS: Partial<Record<number, string>> = {
  403: 'pin',
  429: 'limite',
}

/** The PIN of `person` as this Casa browser sent it: her proof, or the
 * status of the refusal, with the seconds until another is taken (#3675). Null when the browser is in no Casa. */
async function enterPin(request: Request, form: FormData, person: string) {
  const entry = sharedSession(request)
  if (!entry) return null
  const checked = await checkPin(
    appLinkEngine(),
    entry.access,
    person,
    form.get('pin'),
    request,
  )
  return typeof checked === 'string'
    ? { entry, proof: checked, status: 200 }
    : {
        entry,
        status: checked.status,
        wait: waitSeconds(checked.headers.get('retry-after')),
      }
}

function unlockTarget(entry: SharedSession, form: FormData, person: string) {
  const primary = form.get('principal') ?? person
  if (typeof primary !== 'string') return null
  const session = form.get('sessao')
  const group = typeof session === 'string' && entry.groups.get(session)
  const scope = group ? group.attendees.join(',') : primary
  if (scope !== entry.primary) return null
  const people = primary.split(',')
  if (session || people.length === 1)
    return { primary, session, people, chooser: null }
  const chooser = groupChooser(form, people)
  return chooser ? { primary, session, people, chooser } : null
}

function profilePath(
  primary: string,
  explore: FormDataEntryValue | null,
  session: FormDataEntryValue | null,
  chooser: string | null,
) {
  const params = new URLSearchParams()
  if (chooser) params.set('escolha', chooser)
  if (primary) params.set('pessoa', primary)
  if (typeof session === 'string' && session) params.set('sessao', session)
  if (typeof explore === 'string')
    params.set('explorar', explore.slice(0, 8000))
  return '/perfis?' + params.toString()
}

async function savePin(
  request: Request,
  owner: Owner,
  person: string,
  form: FormData,
) {
  const remove = form.get('remover') === 'sim'
  const value = remove ? null : (form.get('pin') ?? '')
  if (value !== null && typeof value !== 'string') return invalid()
  const options = { owner: owner.person }
  const saved = await appEngine().run(setProfilePin(person, value), options)
  const done = remove ? 'feito=removido' : 'feito=pin'
  const query = person === owner.person ? '' : 'pessoa=' + person + '&'
  const to = (status: string) =>
    sharedRedirect(MY_PROFILE_PATH + '?' + query + status + '#pin')
  return saved.exitCode === 0
    ? stillOpen(request, owner, person, to(done))
    : to('erro=pin')
}

/** A new PIN closes her profile everywhere but in the browser she set it in
 * (#3678): `page` with the proof of it, for her own alone. */
async function stillOpen(
  request: Request,
  owner: Owner,
  person: string,
  page: Response,
) {
  if (person !== owner.person) return page
  const proof = await authFromEnvironment().keepOwnOpen(request)
  if (proof) page.headers.append('set-cookie', proof)
  return page
}

function validLookupQuery(query: unknown): query is string {
  return typeof query === 'string' && query.length <= 120
}

function discoveryGroup(value: unknown, others: readonly { person: string }[]) {
  const group = typeof value === 'string' && value ? value.split(',') : []
  const allowed = new Set(others.map((p) => p.person))
  return group.every((id) => allowed.has(id)) &&
    new Set(group).size === group.length
    ? group
    : false
}

function discoveryCursor(value: unknown) {
  return typeof value === 'string' && value ? value.slice(0, 2000) : undefined
}

async function discoveryMenu(engine: Engine, person: string) {
  const menu = await engine.run(browseOptions, { owner: person })
  return menu.exitCode === 0
    ? firstPageOptions(engine, person, menu.output)
    : null
}

async function discovery(
  engine: Engine,
  person: string,
  filters: Record<string, unknown>,
  casa: {
    household: string
    profiles: readonly { person: string; name: string; locked?: boolean }[]
  },
  { stored, shows = false }: { stored?: StoredGroup; shows?: boolean } = {},
) {
  const others = casa.profiles.filter((p) => p.person !== person)
  const group = discoveryGroup(filters.grupo, others)
  if (!group) return false
  const attendees = new Set(group)
  const locked = others.find((p) => p.locked && attendees.has(p.person))
  if (locked) return { locked }
  const search = await childSearch(
    engine,
    [person, ...group],
    discoverySearch(filters),
  )
  const listed = group.length === 0 && destaqueDiscovery(filters.destaque)
  if (listed) return listed(engine, person, { filters, search, others, shows })
  const results = await discoveryResults(engine, person, filters, search, {
    group,
    household: casa.household,
    stored,
  })
  if (!results) return null
  const [options, arrivals] = await Promise.all([
    results.options ?? discoveryMenu(engine, person),
    withServices(engine, person),
  ])
  if (!options) return null
  return {
    films: results.films,
    total: discoveryTotal(search, results.total),
    warnings: results.warnings,
    computing: results.computing,
    streaming: results.streaming,
    next: results.next,
    groups: discoveryGroups(options, others),
    // The chips the web's Explorar draws (#2154): sort, quick, logos and
    // what is on, from the same builder.
    chrome: exploreChrome(search, options, {
      group: group.length > 0,
      arrivals,
    }),
  }
}

type DestaqueAsk = {
  filters: Record<string, unknown>
  search: GallerySearch
  others: readonly { person: string; name: string }[]
  /** The app has the shows of the Lançamentos (#4086). */
  shows: boolean
}

/** The list of a Destaque of its own, when the filters name one. */
function destaqueDiscovery(destaque: unknown) {
  if (destaque === 'lancamentos') return releaseDiscovery
  return destaque === 'chegou' ? arrivalDiscovery : null
}

/** The title cards of the releases the Catálogo has. */
const releaseTitleCards = (
  engine: Engine,
  person: string,
  items: readonly Release[],
) =>
  withTitleCards(
    engine,
    person,
    items.flatMap(({ filmId }) => (filmId === null ? [] : [{ id: filmId }])),
  )

/** The cards of the Lançamentos: each with its opening, a season's opening
 * the show there, and one out of the Catálogo with TMDB's address. */
async function releaseCards(
  engine: Engine,
  person: string,
  items: readonly Release[],
  today: string,
) {
  const cards = await releaseTitleCards(engine, person, items)
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  const year = Number(today.slice(0, 4))
  return items.map((item) => {
    const card = item.filmId === null ? undefined : cardOf.get(item.filmId)
    const kind = releaseTitleKind(item.kind)
    return {
      ...(card
        ? { ...card, title: card.title ?? item.title }
        : {
            id: `tmdb-${kind}-${item.tmdbId}`,
            title: item.title,
            ...(kind === 'show' && { kind }),
            ...(item.anime && { anime: item.anime }),
            ...(item.poster !== null && { poster: item.poster }),
            outside: tmdbTitleUrl(item.tmdbId, kind),
          }),
      ...(item.season !== undefined && { newSeason: item.season }),
      release: {
        date: shortDate(item.date, year),
        place: placeOf(item),
        ...(item.originalTitle !== null && {
          originalTitle: item.originalTitle,
        }),
      },
    }
  })
}

/** The Lançamentos in the web's two sections (#4086), and all their titles in
 * that order. */
async function sectionedReleases(
  engine: Engine,
  person: string,
  items: readonly Release[],
  search: GallerySearch,
) {
  const asked = await engine.run(requestToday)
  // Today never fails: it only reads `FILMES_HOJE` or the clock.
  const today = asked.exitCode === 0 ? asked.output : ''
  const sections = releaseSections(items, today, search)
  return {
    films: await releaseCards(
      engine,
      person,
      sections.flatMap((section) => section.items),
      today,
    ),
    sections: sections.map(({ items: held, ...section }) => ({
      ...section,
      films: held.length,
    })),
  }
}

/** The films in the Catálogo alone, which is all an app from before #4086
 * can show. */
async function filmReleases(
  engine: Engine,
  person: string,
  items: readonly Release[],
) {
  const cards = await releaseTitleCards(engine, person, items)
  return { films: groupTitles(cards, undefined) }
}

/** Lançamentos as Explorar's Destaque on the phone and the TV (#2716): the
 * web's release list with her kinds (#4086), or its films alone for an app
 * that does not ask for the `shows`; only what her age allows (#1957), under
 * the Destaque's chip row. */
async function releaseDiscovery(
  engine: Engine,
  person: string,
  { search, others, shows }: DestaqueAsk,
) {
  const rating = search.classificacao
  const [listed, options, arrivals] = await Promise.all([
    engine.run(
      releaseList({
        viewer: person,
        kinds: shows ? kindSides(search) : { include: ['film'] },
        ...(rating !== undefined && { maxAgeRating: badgeOf(rating) }),
      }),
      { owner: person },
    ),
    discoveryMenu(engine, person),
    withServices(engine, person),
  ])
  if (listed.exitCode !== 0 || !options) return null
  const { items, warnings } = listed.output
  const page = await (shows
    ? sectionedReleases(engine, person, items, search)
    : filmReleases(engine, person, items))
  return {
    ...page,
    animeCalendar: listed.output.animeCalendar,
    total: page.films.length,
    warnings,
    next: null,
    groups: discoveryGroups(options, others),
    chrome: exploreChrome(search, options, {
      highlight: 'lancamentos',
      arrivals,
      kinds: shows,
    }),
  }
}

/** Whether one of her Casas has Serviços: Chegou is then a Destaque. */
async function withServices(engine: Engine, person: string) {
  const mine = await engine.run(listHouseholds({}), { owner: person })
  return (
    mine.exitCode === 0 &&
    mine.output.households.some((household) => household.services.length > 0)
  )
}

const NO_ARRIVALS = { items: [], next: null, withServices: 0 }

/** A page of what arrived in her Casas; null when the engine cannot say.
 * Only a Dono has Casas: for another Pessoa nothing arrived. */
async function arrivalsPage(engine: Engine, person: string, before?: string) {
  const listed = await engine.run(
    householdArrivals({ ...(before && { before }) }),
    { owner: person },
  )
  if (listed.exitCode === 0) return listed.output
  return listed.output.error.code === 'invalid_usage' ? NO_ARRIVALS : null
}

/** The films as her cards, each once (one may arrive in two of her Casas),
 * only what her age allows. */
async function allowedCards(
  engine: Engine,
  person: string,
  films: readonly string[],
) {
  const ids = [...new Set(films)].map((id) => ({ id }))
  const allowed = await engine.run(forChildren([person], ids))
  if (allowed.exitCode !== 0) return null
  const cards = await withTitleCards(engine, person, allowed.output)
  return groupTitles(cards, undefined)
}

/** Chegou as Explorar's Destaque on the phone and the TV (#2868): the
 * films of the web's list, the newest arrival first, under the Destaque's
 * chip row. */
async function arrivalDiscovery(
  engine: Engine,
  person: string,
  { filters, others }: DestaqueAsk,
) {
  const before = discoveryCursor(filters.cursor)
  const [page, options] = await Promise.all([
    arrivalsPage(engine, person, before),
    discoveryMenu(engine, person),
  ])
  if (!page || !options) return null
  const films = await allowedCards(
    engine,
    person,
    page.items.map((item) => item.film),
  )
  if (!films) return null
  const partial = before !== undefined || page.next !== null
  return {
    films,
    // A page of the list, not all of it.
    total: partial ? null : films.length,
    warnings: films.length || partial ? [] : [EXPLORE_WORDS.noArrivals],
    next: page.next,
    groups: discoveryGroups(options, others),
    chrome: exploreChrome({}, options, {
      highlight: 'chegou',
      arrivals: page.withServices > 0,
    }),
  }
}

/** The titles Explorar lists, as cards (#2151) the web's Explorar draws,
 * none of their facts stripped: a group's from its Recomendação (the one
 * kept, or a new one), her own from the Galeria. */
async function discoveryResults(
  engine: Engine,
  person: string,
  filters: Record<string, unknown>,
  search: GallerySearch,
  {
    group,
    household,
    stored,
  }: { group: string[]; household: string; stored?: StoredGroup },
) {
  if (!stored && !group.length)
    return galleryPage(engine, person, search, {
      cursor: discoveryCursor(filters.cursor),
      app: true,
    })
  const unseen = filters.visto !== 'todos'
  const results = stored
    ? groupResults(stored)
    : await groupFilms(
        engine,
        groupRequest(person, group, household, search, unseen),
      )
  if (!results) return null
  const rows = await groupCards(engine, person, results.films)
  const films = groupTitles(rows, search.q)
  const warnings = groupWarnings(results.warnings, search)
  return { ...results, films, warnings, total: films.length }
}

const GROUP_KINDS = { filme: 'film', serie: 'show' } as const

/** A Recomendação is of one kind: a group whose kinds ask for both is told
 * which it got (#2713). */
function groupWarnings(warnings: readonly string[], search: GallerySearch) {
  if (singleKind(search)) return warnings
  const said = groupAnime(search) ? 'anime' : groupKind(search)
  return [...warnings, EXPLORE_WORDS.groupKind[said]]
}

function groupTitles<T extends { id: string; title?: string | null }>(
  rows: readonly T[],
  query: string | undefined,
) {
  const cards = rows.map((card) => ({ ...card, title: card.title ?? card.id }))
  const key = searchKey(query ?? '')
  return key.length < 2
    ? cards
    : cards.filter(({ title }) => {
        const normalized: string = searchKey(title)
        return normalized.includes(key)
      })
}

/** A group's titles as cards (#2151): the synopsis the group's screen
 * shows, and her Nota prevista where the Recomendação gave one. */
function groupCards(
  engine: Engine,
  person: string,
  films: readonly {
    id: string
    synopsis?: string | null
    predictedRating?: Readonly<
      Record<string, { value: number; confidence: number }>
    >
  }[],
) {
  return withTitleCards(
    engine,
    person,
    films.map(({ id, synopsis, predictedRating }) => {
      const rating = predictedRating?.[person]
      return {
        id,
        ...(synopsis !== undefined && { synopsis }),
        ...(rating && {
          predicted: { value: rating.value, confidence: rating.confidence },
        }),
      }
    }),
  )
}

/** Explorar's titles, or a field's options, for a profile open on the device;
 * `within`, those of the page of a studio, a country or a language (#3818),
 * or the Parecidos of a title (#3841), which `attendees`, everyone watching,
 * keep to the youngest child among them (#4519). */
async function discover(
  engine: Engine,
  shown: Parameters<typeof discovery>[3],
  {
    person,
    filters,
    field,
    query,
    ...asked
  }: Record<string, unknown> & { person: string },
) {
  const within = withinOf(asked.within)
  if (asked.within !== undefined && !within) return invalid()
  const { attendees = [] } = asked
  if (
    !strings(attendees) ||
    attendees.some((id) => !shown.profiles.some((p) => p.person === id))
  )
    return invalid()
  const watching: Watching = [person, ...attendees]
  if (typeof field === 'string' && validLookupQuery(query))
    return response({
      options: await discoveryOptions(engine, {
        person,
        field,
        query,
        filters,
        within,
        watching,
      }),
    })
  if (!object(filters)) return invalid()
  if (field === 'tag')
    return response({
      tags: await tagMenu(
        engine,
        await tagsOf(engine, person, filters, within, watching),
        tagsAsked(asked),
      ),
    })
  return discoveryResponse(
    await (within
      ? facetDiscovery(engine, watching, within, filters, logEngineError)
      : discovery(engine, person, filters, shown, {
          shows: asked.shows === true,
        })),
  )
}

function discoveryResponse(
  page: Awaited<ReturnType<typeof discovery | typeof facetDiscovery>>,
) {
  if (page === false) return invalid()
  if (!page) return response({ error: 'unavailable' }, 503)
  return 'locked' in page ? forbidden() : response(page)
}

function discoveryTotal(search: GallerySearch, total: number) {
  return search.servico || search['sem-servico'] ? null : total
}

async function groupFilms(
  engine: Engine,
  request: ReturnType<typeof groupRequest>,
) {
  const ranked = await engine.run(groupRecommendation(request))
  if (ranked.exitCode !== 0) return null
  return groupResults(ranked.output)
}

/** What a group's Explorar asks of the engine. */
const groupRequest = (
  person: string,
  group: readonly string[],
  household: string,
  search: GallerySearch,
  unseen: boolean,
) => ({
  attendees: [person, ...group],
  household,
  kind: GROUP_KINDS[groupKind(search)],
  ...groupOptions(search, person, unseen),
})

/** One side of the filters under the group's kind, which the Recomendação
 * takes apart (#3172), as it takes Anime alone (#3190): of the kinds, only
 * what still narrows it stays, such as Séries without Anime. */
function ofGroupKind(
  filter: ListFilter | undefined,
  kind: 'film' | 'show',
  side: 'include' | 'exclude',
) {
  if (!filter?.kinds) return filter
  const { kinds, ...rest } = filter
  const narrows =
    side === 'include'
      ? []
      : kinds.filter((each) => each === kind || each === 'anime')
  return narrows.length > 0 ? { ...rest, kinds: narrows } : rest
}

function groupOptions(search: GallerySearch, person: string, unseen: boolean) {
  const {
    include,
    exclude,
    allTags,
    offerTypes,
    topRated,
    notTopRated,
    maxAgeRating,
    aboveAgeRating,
    minRating,
    belowRating,
    minVotes,
    belowVotes,
  } = browseRequestOf(search, person)
  const kind = GROUP_KINDS[groupKind(search)]
  return {
    minRating,
    minVotes,
    unseen,
    ...(groupAnime(search) && { anime: true }),
    filters: {
      include: ofGroupKind(include, kind, 'include'),
      exclude: ofGroupKind(exclude, kind, 'exclude'),
      allTags,
      offerTypes,
      topRated,
      notTopRated,
      belowRating,
      belowVotes,
      maxAgeRating,
      aboveAgeRating,
    },
  }
}

function groupResults<T>({
  films,
  warnings,
}: {
  films: readonly T[]
  warnings: readonly string[]
}) {
  return {
    films,
    warnings,
    total: films.length,
    next: null,
    options: undefined,
    computing: undefined,
    streaming: undefined,
  }
}

/** What the tags are read under: her filters, up to the age of whoever
 * watches with her, and in a group the titles its Recomendação takes. */
async function tagsOf(
  engine: Engine,
  person: string,
  filters: unknown,
  within?: Within,
  watching: Watching = [person],
): Promise<TagsOf> {
  const { grupo, ...own } = object(filters) ? filters : {}
  if (within) return facetTags(engine, watching, within, own)
  const group = typeof grupo === 'string' && grupo ? grupo.split(',') : []
  const search = await childSearch(
    engine,
    [person, ...group],
    discoverySearch(own),
  )
  if (group.length === 0) return { person, search }
  const kind = GROUP_KINDS[groupKind(search)]
  return {
    person,
    search,
    listed: (request) => ({
      ...request,
      kind,
      candidates: true,
      ...(own.visto !== 'todos' && { person, seen: 'unseen' as const }),
      include: {
        ...ofGroupKind(request.include, kind, 'include'),
        ...(groupAnime(search) && { kinds: ['anime'] }),
      },
      exclude: ofGroupKind(request.exclude, kind, 'exclude'),
    }),
  }
}

const tagsAsked = ({ group, limit }: Record<string, unknown>): TagsAsked => ({
  ...(typeof group === 'string' && { group }),
  ...(typeof limit === 'number' && { limit }),
})

type OptionsAsked = {
  person: string
  field: string
  query: string
  filters: unknown
  within?: Within
  watching?: Watching
}

async function suggestedNames(
  engine: Engine,
  watching: Watching,
  query: string,
) {
  const found = valueOrCode(
    'TV names',
    await engine.run(searchCatalog({ query, kinds: ['person'] })),
  )
  if (!found) return []
  // A name needs a visible credit. Disambiguate names only after removing
  // titles the youngest viewer cannot see.
  const people = found.people
  const hidden = valueOrCode(
    'TV credits',
    await engine.run(
      titlesOverLimit(
        watching,
        people.flatMap(({ knownFor }) => knownFor.map(({ id }) => id)),
      ),
    ),
  )
  if (!hidden) return []
  const hiddenIds = new Set(hidden)
  return namedOptions(
    people.flatMap(({ id, label, knownFor }) => {
      const visible = knownFor.filter((film) => !hiddenIds.has(film.id))
      return visible.length ? [{ id, label, knownFor: visible }] : []
    }),
  )
}

async function discoveryOptions(
  engine: Engine,
  { person, field, query, filters, within, watching }: OptionsAsked,
) {
  const lookup = {
    saga: 'sagas',
    compositor: 'composers',
    estudio: 'studios',
  } as const
  if (field === 'tag')
    return (
      (await tagsFound(
        engine,
        await tagsOf(engine, person, filters, within, watching),
        query,
      )) ?? []
    )
  // A label may say a title: none over a child's limit.
  const inLimit = <A>(read: () => Promise<A>) =>
    withinChild(engine, { person, borrowed: true }, null, read)
  if (field === 'sugestoes')
    return suggestedNames(engine, watching ?? [person], query)
  if (field === 'com') {
    const names = await inLimit(() =>
      engine.run(searchCatalog({ query, kinds: ['person'] })),
    )
    return names.exitCode === 0 ? namedOptions(names.output.people) : []
  }
  if (!Object.hasOwn(lookup, field)) return []
  const items = await inLimit(() =>
    engine.run(searchFilterItems(lookup[field as keyof typeof lookup], query)),
  )
  return items.exitCode === 0 ? namedOptions(items.output) : []
}

async function discoveryAccess(request: Request, person: string) {
  const entry = sharedSession(request)
  if (entry?.discovery?.attendees[0] !== person) return null
  const { attendees, session } = entry.discovery
  const engine = appEngine()
  const profiles = await browserProfiles(entry)
  if (profiles.exitCode !== 0) return null
  const viewers = selectedProfiles(attendees, profiles.output.profiles)
  if (session) {
    const current = await engine.run(
      restoreGroup(entry.access, session, attendees),
    )
    if (current.exitCode !== 0) return null
  }
  if (!viewers || viewers.some((p) => p.locked)) return null
  return profiles.output
}

export async function sharedCount(
  request: Request,
  person: string,
  filters: Record<string, string>,
) {
  if (
    !object(filters) ||
    typeof person !== 'string' ||
    JSON.stringify(filters).length > 8000 ||
    filters.servico ||
    filters['sem-servico']
  )
    return null
  const casa = await discoveryAccess(request, person)
  if (!casa) return null
  if (!filters.grupo) {
    const search = await childSearch(
      appEngine(),
      [person],
      discoverySearch(filters),
    )
    return appGalleryCount(person, search)
  }
  const page = await discovery(appEngine(), person, filters, casa)
  return page && 'total' in page ? (page.total ?? null) : null
}

export async function sharedOptions(
  request: Request,
  asked: Omit<OptionsAsked, 'filters'> & {
    filters?: Record<string, string>
  },
) {
  if (!(await discoveryAccess(request, asked.person))) return []
  return discoveryOptions(appEngine(), { filters: {}, ...asked })
}

/** Every tag with a title under the Casa's filters, in its group (#3371). */
export async function sharedTags(
  request: Request,
  person: string,
  filters: Record<string, string>,
  asked: TagsAsked,
) {
  if (!(await discoveryAccess(request, person))) return null
  const engine = appEngine()
  return tagMenu(engine, await tagsOf(engine, person, filters), asked)
}

function castCode({ season, episode }: PlaybackSource) {
  if (positive(season) && positive(episode)) return `T${season}E${episode}`
  if (season === undefined && episode === undefined) return ''
}
function availableTitles(household: string, sources = configuredSources()) {
  return (credential: PlaybackCredential) => {
    const titles = new Map<string, Set<string>>()
    for (const source of sources ?? []) {
      const { film } = source
      if (source.household !== household || typeof film !== 'string') continue
      const code = castCode(source)
      if (code === undefined || !authorizedSource(source, credential)) continue
      const codes = titles.get(film) ?? new Set<string>()
      codes.add(code)
      titles.set(film, codes)
    }
    return titles
  }
}

function sharedDownload(entry: SharedSession, body: Record<string, unknown>) {
  const audience = sharedAudience(entry, body)
  if (
    !audience ||
    typeof body.person !== 'string' ||
    !audience.people.has(body.person)
  )
    return invalid()
  return pairedDownload(appEngine(), entry.access, body)
}

async function downloadScope(
  engine: Engine,
  token: string | BrowserAccess | null,
  household: string,
  person: string,
  owner?: Owner,
) {
  if (token === null)
    return ownerDownloadScope(engine, household, person, owner)
  const group = await engine.run(groupMembers(token))
  if (group.exitCode !== 0) return null
  const member = group.output.members.find((m) => m.slug === person)
  if (!member || group.output.h.slug !== household) return null
  return {
    household,
    person,
    name: member.name,
    devices: pairedDevices(group.output.h),
    receiver: typeof token === 'string' ? group.output.id : undefined,
  }
}

async function ownerDownloadScope(
  engine: Engine,
  household: string,
  person: string,
  owner?: Owner,
) {
  if (!owner || owner.person !== person) return null
  const list = await engine.run(householdTvs(household), {
    owner: owner.person,
  })
  if (list.exitCode !== 0) return null
  return { household, person, name: owner.name, devices: list.output }
}

async function downloadCodes(
  engine: Engine,
  film: string,
  person: string,
  season: unknown,
  episodeId: unknown,
) {
  if (!positive(season)) return new Set([''])
  const show = await engine.run(
    showEpisodes({ show: film, viewer: { person }, whole: true }),
  )
  if (show.exitCode !== 0) return null
  // The page may be from before the episode got its IMDb id (#4083).
  const current =
    typeof episodeId === 'string'
      ? valueOrCode(
          'current episode',
          await engine.run(currentEpisode(episodeId)),
        )
      : undefined
  if (current === null) return null
  const isAsked = (item: {
    episode: string
    season: number | null
    placeholder?: true
  }) =>
    current
      ? item.episode === current &&
        (item.season === season || current !== episodeId)
      : !episodeId && item.season === season && !item.placeholder
  return new Set(
    show.output.episodes.filter(isAsked).flatMap(({ code }) => code || []),
  )
}

async function pairedDownload(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  owner?: Owner,
) {
  const { household, person } = body
  if (typeof household !== 'string' || typeof person !== 'string')
    return invalid()
  const options = owner ? { owner: owner.person } : undefined
  const access = await engine.run(
    playbackCredential(household, [person], token, ''),
    options,
  )
  if (access.exitCode !== 0) return forbidden()
  const scope = await downloadScope(engine, token, household, person, owner)
  if (!scope) return forbidden()
  if (body.inbox === true) return downloadExchange(scope, body, [])
  return sendDownload(engine, token, body, scope, options)
}

async function sendDownload(
  engine: Engine,
  token: string | BrowserAccess | null,
  body: Record<string, unknown>,
  scope: Parameters<typeof downloadExchange>[0],
  options?: { owner: string },
) {
  const { household, person } = scope
  const { film, season } = body
  if (!validFilmId(film)) return invalid()
  const codes = await downloadCodes(
    engine,
    film,
    person,
    season,
    body.episodeId,
  )
  if (!codes) return invalid()
  const titles = await engine.run(
    castTitles(household, [person], token, () => new Map([[film, codes]]), ''),
    options,
  )
  if (titles.exitCode !== 0 || !titles.output.length) return invalid()
  const former = valueOrCode(
    'former episodes',
    await engine.run(formerEpisodes(film)),
  )
  if (former === null) return invalid()
  return downloadExchange(
    scope,
    body,
    titles.output.map((title) => ({
      ...title,
      former: title.item && former.get(title.item.episode),
    })),
  )
}

/** With the addons there is no list of titles to look in: the one asked
 * for counts, and playing it is what finds its source (#3037). */
async function anyTitle(engine: Engine, film: string) {
  const show = await engine.run(showEpisodes({ show: film, whole: true }))
  const episodes = show.exitCode === 0 ? show.output.episodes : []
  const codes = new Set(['', ...episodes.flatMap(({ code }) => code ?? [])])
  return () => new Map([[film, codes]])
}

/** The titles to look for a cast in: the one asked for, or the Casa's list. */
async function titlesToCast(engine: Engine, household: string, film: unknown) {
  return typeof film === 'string' && dynamicSources()
    ? anyTitle(engine, film)
    : availableTitles(household)
}

async function casting(
  engine: Engine,
  token: string | null,
  { household, attendees, film }: Record<string, unknown>,
) {
  if (typeof household !== 'string' || !strings(attendees)) return invalid()
  const read = castTitles(
    household,
    attendees,
    token,
    await titlesToCast(engine, household, film),
  )
  const titles = await engine.run(read, { reader: attendees[0] })
  if (titles.exitCode !== 0 || film === undefined) return result(titles)
  if (typeof film !== 'string') return invalid()
  const allowed = await engine.run(childMayPlay(attendees, film))
  if (allowed.exitCode !== 0) return result(allowed)
  if (!allowed.output) return response({ error: 'age_rating' }, 403)
  // CastHandoff and ViewingActivity read one display string, plus the episode.
  return response(
    titles.output
      .filter((entry) => entry.film === film)
      .map(({ secondTitle, ...entry }) => ({
        ...entry,
        title: titleLine({ title: entry.title, secondTitle }),
      })),
  )
}

export async function householdEpisodeChange(
  request: Request,
  input: {
    person: string
    session: string
    explore?: string
    film: string
    chooser: string
    episode: string
    requestId: string
    undo?: string
  },
) {
  const { person, session, explore, film, chooser, episode, requestId, undo } =
    input
  const entry = sharedSession(request)
  if (!entry) return null
  const view = await householdView(
    request,
    person,
    session,
    explore,
    film,
    'refresh',
  )
  const selected = view?.selected
  if (
    !selected ||
    selected.chooser !== chooser ||
    !selected.viewerProgress ||
    !selected.seasons.some((s) =>
      s.episodes.some((e) => e.episode === episode),
    ) ||
    !(await householdTitle(selected, film))?.you
  )
    return null
  const key = episodeKey()
  if (!key) return null
  const actor = { person: chooser, name: chooser, email: '' }
  const result = await changeEpisodes(
    {
      show: film,
      requestId,
      ...(undo === undefined ? { upTo: episode } : { undo }),
    },
    appEngine(),
    actor,
    'browser:' + entry.access.browser,
    key,
  )
  if (!result.ok) return null
  const body = (await result.json()) as { undo?: string }
  return { undo: body.undo ?? null }
}
