// The engine in TypeScript, with Effect v4 throughout (map #72). The Python
// engine (`filmes/`) still answers the CLI and the MCP until the port is done.

export * from './compat/index.ts'
export {
  consult,
  type ConsultResult,
  type ConsultValue,
} from './consult/consult.ts'
export { consultSchema, type SchemaTable } from './consult/schema.ts'
export {
  contribution,
  evidenceToJson,
  makeEvidence,
  requestLine,
  withoutFact,
  type Evidence,
  type EvidenceJson,
} from './evidence/Evidence.ts'
export * from './evidence/ruler.ts'
export {
  KINDS,
  STRENGTHS,
  type Kind,
  type Level,
  type Link,
  type Strength,
} from './evidence/strength.ts'
export * from './evidence/wording.ts'
export { genreInPortuguese, WIKIDATA_GENRE } from './catalog/genres.ts'
export {
  SEARCH_KINDS,
  SEARCH_LIMIT,
  SEARCH_LIMIT_MAX,
  SEARCH_MIN_LENGTH,
  searchCatalog,
  type CatalogSearch,
  type CatalogSearchRequest,
  type EntityMatch,
  type FilmMatch,
  type FilmRef,
  type ShowMatch,
  type SearchKind,
} from './catalog/search.ts'
export { searchKey } from './catalog/search-key.ts'
export {
  searchFilterItems,
  type FilterItemField,
} from './catalog/list-filter-search.ts'
export { personIds } from './catalog/person-name.ts'
export {
  BROWSE_LIMIT,
  BROWSE_LIMIT_MAX,
  BROWSE_SORTS,
  RELEASE_YEARS,
  type ReleaseYear,
  browseCatalog,
  browseCount,
  browseOptions,
  type BrowseCountRequest,
  type BrowseFilm,
  type BrowseOption,
  type BrowseOptions,
  type BrowsePage,
  type BrowseRequest,
  type BrowseSort,
  warmGallery,
} from './catalog/browse.ts'
export {
  computePredictions,
  type ComputePredictionsRequest,
} from './catalog/stored-predictions.ts'
export {
  AWARD_STATUSES,
  type AwardOption,
  type AwardStatus,
  type CuratedListOption,
  type TopRatedOption,
} from './catalog/browse-shelves.ts'
export {
  type BrowseService,
  type BrowseStreaming,
  OFFER_TYPES,
  type OfferType,
} from './catalog/browse-streaming.ts'
export { type BrowsePerson } from './catalog/browse-people.ts'
export {
  LIST_FILTER_FIELDS,
  listFiltersLabel,
  type ListFilter,
  type ListFilterField,
  type ListFilters,
} from './catalog/list-filters.ts'
export { filmCovers, type CoversRequest } from './catalog/covers.ts'
export {
  releases,
  RELEASE_MIN_PREDICTED,
  TMDB_GENRES,
  RELEASES_AFTER,
  RELEASES_BEFORE,
  type Release,
  type Releases,
  type ReleaseSort,
  type ReleasesRequest,
} from './catalog/releases.ts'
export {
  shelfPage,
  shelves,
  SHELF_PAGE_SIZES,
  type Shelf,
  type ShelfPage,
  type ShelfPageRequest,
  type ShelfKey,
  type Shelves,
  type ShelvesRequest,
} from './recommendation/shelves.ts'
export {
  tip,
  TIP_POOL,
  type Tip,
  type TipRequest,
} from './recommendation/tip.ts'
export {
  filmCard,
  type FilmCard,
  type FilmCardRequest,
} from './catalog/film-card.ts'
export { filmCards, type PublicFilmCard } from './catalog/cards.ts'
export {
  contentNotes,
  type ContentNote,
  type ContentNotes,
  type ContentNotesRequest,
} from './catalog/content-notes.ts'
export { CLASSIND_BADGES } from './catalog/age-rating.ts'
export {
  filmDetails,
  type CastMember,
  type ClassIndRating,
  type DetailEntity,
  type FilmCrew,
  type FilmDetails,
  type FilmDetailsRequest,
  type FilmTag,
} from './catalog/film-details.ts'
export {
  filmPage,
  type FilmPage,
  type FilmPageLine,
  type FilmPageRequest,
  type FilmPageViewer,
  type FilmPageWatch,
  type StatementKind,
  type FilmPerson,
  type FilmSeries,
  type RelatedFilm,
  type SeriesFilm,
  type ViewerFact,
} from './catalog/film-page.ts'
export type {
  PageEpisode,
  ShowPageProgress,
  ShowSeason,
} from './catalog/show-page.ts'
export {
  NAME_ROLES,
  namePage,
  type NameFilm,
  type NamePage,
  type NamePerson,
  type NamePageRequest,
  type NamePageViewer,
  type NameRole,
  type NameRoleFilms,
} from './catalog/name-page.ts'
export {
  SAGAS_LIMIT,
  SAGAS_LIMIT_MAX,
  sagaFilms,
  sagas,
  type Saga,
  type SagaFilm,
  type SagaFilms,
  type SagaFilmsRequest,
  type Sagas,
  type SagasRequest,
} from './catalog/sagas.ts'
export {
  watchProviders,
  withWatchProviders,
  type FilmWatchProviders,
  type WatchProvidersRequest,
} from './catalog/watch-providers.ts'
export {
  EXPORT_FORMATS,
  exportRatings,
  type ExportFormat,
  type ExportResult,
} from './export/export.ts'
export { IMDB_HEADER } from './export/imdb.ts'
export {
  exportFilmList,
  type FilmListExport,
  type FilmListExportInput,
} from './export/letterboxd-list.ts'
export { sendAllToTrakt, type TraktSendResult } from './export/trakt.ts'
export {
  exportMyData,
  type MyData,
  type MyDataInput,
} from './export/my-data.ts'
export {
  restoreMyData,
  type RestoreCounts,
  type RestoreInput,
  type RestoreReport,
} from './imports/restore.ts'
export { resolveAttendees } from './recommendation/attendees.ts'
export {
  predictionBreakdown,
  type ExplainedPrediction,
  type PredictionBreakdown,
  type PredictionBreakdownRequest,
  type PredictionSpread,
} from './recommendation/prediction-breakdown.ts'
export {
  attributionsOf,
  CREDITS,
  TRAKT_ATTRIBUTION,
  type Attribution,
  type Credit,
  type CreditSource,
} from './recommendation/attributions.ts'
export {
  catalogFilm,
  chooseCandidates,
  prepareSelection,
  type Candidate,
  type CandidateSelection,
} from './recommendation/candidates.ts'
export {
  CONSTRAINT_ORDER,
  drop,
  makeConstraintSet,
  pass,
  type Constraint,
  type ConstraintContext,
  type ConstraintEffect,
  type ConstraintModule,
  type ConstraintName,
  type ConstraintSet,
  type Drop,
  type Pass,
  type StoredConstraint,
  type TagRemoval,
  type Verdict,
} from './recommendation/constraints.ts'
export type { RemovedFilm } from './recommendation/removed.ts'
export {
  CONSTRAINT_MODULES,
  constraintLabel,
  inheritConstraints,
  readConstraints,
  replacingList,
  storedConstraints,
  type ConstraintRequest,
} from './recommendation/constraints/index.ts'
export {
  DEFAULT_SERIES_ORDER,
  SERIES_ORDER_MODES,
  type SeriesOrderMode,
  type UnseenBefore,
} from './recommendation/constraints/series-order.ts'
export {
  groupSatisfaction,
  satisfactionLine,
  type GroupSatisfaction,
} from './recommendation/group-satisfaction.ts'
export {
  filmHeader,
  firstSentence,
  type FilmHeader,
} from './recommendation/header.ts'
export { readMoods, resolveMoods, type Mood } from './recommendation/moods.ts'
export {
  POPULAR_TAGS_LIMIT,
  popularTags,
  type PopularTag,
  type PopularTagsRequest,
} from './recommendation/popular-tags.ts'
export {
  searchTags,
  TAG_SEARCH_LIMIT,
  TAG_SEARCH_LIMIT_MAX,
  type TagMatch,
  type TagSearch,
  type TagSearchRequest,
  type TagSource,
} from './recommendation/tag-vocabulary.ts'
export {
  panelSliders,
  type Panel,
  type PanelSlider,
  type PanelStep,
  type PanelStepNumber,
  type SliderName,
} from './recommendation/panel.ts'
export {
  readPresets,
  type ListedPreset,
  type Preset,
  type PresetFields,
} from './recommendation/presets.ts'
export {
  presets,
  programChanges,
  programRemove,
  programRestore,
  programSave,
  withProgram,
  type ProgramSaveInput,
} from './recommendation/programs.ts'
export { mergeReadFields } from './reading/merge-fields.ts'
export {
  readRequest,
  REQUEST_READING_MAX_LENGTH,
  type ReadAmbiguity,
  type ReadItem,
  type RequestReading,
  type RequestReadingInput,
} from './reading/read-request.ts'
export { ADDITION_FIELDS, withAddition } from './reading/addition.ts'
export type { ReadCandidate, ReadField, ReadFields } from './reading/reader.ts'
export {
  drawBets,
  type BetCandidate,
  type BetOdds,
} from './recommendation/bet.ts'
export {
  filmReason,
  type FilmReason,
  type ReasonKind,
} from './recommendation/reason.ts'
export {
  rank,
  rankRequest,
  recommend,
  requestCount,
  type RankOptions,
  type Recommendation,
  type PredictedRating,
  type RecommendedFilm,
  type RecommendRequest,
} from './recommendation/recommend.ts'
export {
  DEFAULT_RULE,
  NEUTRAL_UTILITY,
  RULE_NAMES,
  ruleKey,
  ruleToJson,
  usesSatisfaction,
  type Rule,
  type RuleName,
} from './recommendation/rule.ts'
export { SIGNALS } from './recommendation/signals/index.ts'
export type {
  Round,
  Signal,
  SignalEffect,
} from './recommendation/signals/Signal.ts'
export {
  byConstraint,
  droppedFilms,
  isKept,
  isNew,
  keptWarning,
  place,
  prepareRegenerate,
  type DropCause,
  type Dropped,
  type Regenerate,
  type RemovalCause,
} from './recommendation/kept.ts'
export { individualUtility } from './recommendation/utility.ts'
export {
  applyVetoes,
  isTagGroup,
  taggedByGroup,
  readTagGroups,
  type TagGroup,
  type VetoPath,
  type VetoReport,
} from './recommendation/vetoes.ts'
export {
  deleteSession,
  sessionDeletion,
  type DeleteSessionRequest,
} from './sessions/delete.ts'
export { sessionOrder } from './sessions/order.ts'
export {
  currentVersion,
  filmsInBody,
  fullLine,
  isOpen,
  KIND_IN_BODY,
  newSessionId,
  onScreen,
  readSession,
  sessionBody,
  sessionDuration,
  sessionIds,
  sessionPath,
  sessionRelative,
  SESSIONS_FOLDER,
  sessionVersions,
  shownFilms,
  STRENGTH_IN_BODY,
  VERSION_EXTRAS,
  writeSession,
  type BodyEvidence,
  type BodyFilm,
  type FilmInBody,
  type SessionFile,
  type ShownFilm,
} from './sessions/file.ts'
export {
  comments,
  feedbackSource,
  ratingValue,
  reactions,
  REPORT_LEVELS,
  sessionSeen,
  type Comment,
  type Reaction,
  type ReportLevel,
  type SessionSeen,
} from './sessions/facts.ts'
export {
  DB_RULES,
  loadSessions,
  ownersOf,
  reloadSessions,
  syncSession,
} from './sessions/database.ts'
export {
  satisfactionNow,
  type PersonSatisfactionNow,
  type SatisfactionNow,
} from './sessions/satisfaction-now.ts'
export {
  dropComment,
  recordFeedback,
  type ChosenFilm,
  type FeedbackFact,
  type FeedbackRequest,
  type FeedbackResult,
} from './sessions/feedback.ts'
export {
  addReaction,
  type AddReactionRequest,
  type AddReactionResult,
} from './sessions/reaction.ts'
export {
  recordedFeedback,
  type ToldFeedback,
  type ToldReaction,
} from './sessions/told.ts'
export {
  feedbackEpisodes,
  type ShowEpisodes,
} from './sessions/show-episodes.ts'
export {
  listSessions,
  openSession,
  openSessions,
  recommendationFields,
  sessionContext,
  type OpenSession,
  type RecommendSessionRequest,
  type SessionRecommendation,
  type SessionRef,
  type SessionSummary,
} from './sessions/open.ts'
export { staleSessions, type StaleSession } from './sessions/stale.ts'
export {
  attendeeOptions,
  type AttendeeOptions,
} from './sessions/attendee-options.ts'
export {
  openSessionFront,
  prepareSession,
  recommendSession,
  redoSession,
  editSessionAttendees,
} from './sessions/redo.ts'
export { sessionRedoRequest } from './sessions/redo-request.ts'
export {
  nominateFilm,
  nominationCheck,
  type NominateRequest,
  type NominationCheckRequest,
} from './sessions/nominate.ts'
export { storedNominations as sessionNominations } from './sessions/nominations.ts'
export { openSessionOfToday, type SessionOfToday } from './sessions/reuse.ts'
export {
  guestImportAuthor,
  joinSession,
  redoForGuest,
  sessionGuests,
  type GuestRequest,
  type JoinSessionRequest,
} from './sessions/guest.ts'
export {
  editSessionRequest,
  sessionRequestEditDraft,
  type SessionRequestEdit,
} from './sessions/edit-request.ts'
export {
  answerPairwise,
  decidePairwise,
  pairwiseAnswers,
  pairwiseQuestions,
  pairwiseSource,
  PAIRWISE_RATING,
  type PairwiseAnswer,
  type PairwiseDecision,
  type PairwiseQuestions,
  type PairwiseRequest,
  type WaitingAnswer,
  type WaitingAnswers,
  type WaitingGesture,
} from './sessions/pairwise.ts'
export {
  gesturedFilms,
  type GestureReaction,
  type SeenGesture,
  type SeenReaction,
} from './sessions/seen-gestures.ts'
export { REWATCH_TEXT } from './people/rewatch.ts'
export {
  answerGroupPick,
  groupPickQuestion,
  groupPickSource,
  MAX_GROUP_PICKS,
  type GroupChoice,
  type GroupPickAnswer,
  type GroupPickRequest,
} from './sessions/group-pick.ts'
export { readFilmGroups, type FilmGroup } from './sessions/film-groups.ts'
export {
  confirmTonight,
  reopenVotes,
  sessionTonight,
  tonightOf,
  type ConfirmTonight,
  type ConfirmTonightRequest,
  type ReopenVotes,
  type Tonight,
} from './sessions/tonight.ts'
export {
  surpriseDraw,
  type SurpriseDraw,
  type SurpriseDrawRequest,
} from './sessions/surprise.ts'
export {
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  sessionByCode,
  type JoinCodeMatch,
} from './sessions/join-code.ts'
export { sessionJoinCode } from './sessions/join-code-on-demand.ts'
export {
  addHouseholdMember,
  createHousehold,
  deleteHousehold,
  listHouseholds,
  readHousehold,
  removeHouseholdMember,
  renameHousehold,
  setHouseholdDefaults,
  type SessionHousehold,
  type CreateHouseholdInput,
  type HouseholdJson,
  type MemberInput,
} from './households/households.ts'
export {
  addToHouseholdList,
  householdSeen,
  readHouseholdList,
  removeFromHouseholdList,
  type HouseholdList,
  type HouseholdListFilm,
  type HouseholdListInput,
  type HouseholdSeen,
  type HouseholdSeenBy,
} from './households/list.ts'
export {
  ARRIVALS_PAGE_SIZE,
  householdArrivals,
  type ArrivalItem,
  type ArrivalsInput,
  type ArrivalsPage,
} from './households/arrivals.ts'
export {
  setHouseholdServices,
  streamingServices,
  type HouseholdServicesInput,
  type StreamingServicesJson,
} from './households/services.ts'
export {
  householdHistory,
  type HouseholdHistory,
  type HouseholdSession,
  type MemberSatisfaction,
} from './households/history.ts'
export {
  householdProgress,
  markHouseholdEpisodes,
  unmarkHouseholdEpisodes,
  type HouseholdProgressResult,
  type HouseholdShowProgress,
  type MarkHouseholdEpisodesInput,
  type MarkHouseholdEpisodesResult,
  type UnmarkHouseholdEpisodesInput,
} from './households/episodes.ts'
export {
  COLLECTION_FORMATS,
  type CollectionFormat,
} from './households/collection-file.ts'
export {
  addToCollection,
  householdCollection,
  removeFromCollection,
  type AddToCollectionInput,
  type CollectionFilmJson,
  type CollectionJson,
} from './households/collection.ts'
export {
  castVotes,
  matchAmong,
  matchWaitsOn,
  mostYes,
  nextDeck,
  turnDone,
  turnSize,
  votedBy,
  votingRanOut,
  latestVotes,
  newSinceVote,
  sessionVoters,
  type CastVotes,
  type CastVotesRequest,
  type DealtFilm,
  type TurnAnswers,
  type VoteValue,
} from './sessions/votes.ts'
export { undoNo, type UndoNo, type UndoNoRequest } from './sessions/undo-no.ts'
export { dueNotifications } from './notifications/due.ts'
export {
  markNotified,
  type MarkNotifiedRequest,
} from './notifications/notified.ts'
export { NOTIFICATION_KINDS } from './notifications/kinds/index.ts'
export {
  lastNotificationRun,
  notificationDelay,
  notificationSchedule,
  sendDueNotifications,
  type NotificationRun,
} from './notifications/daily.ts'
export {
  type NotificationSend,
  type PushOutcome,
  type Tally as NotificationTally,
} from './notifications/deliver.ts'
export { sendSessionInvites } from './notifications/invites.ts'
export {
  dropPushSubscription,
  pushSubscriptions,
  setPushKinds,
  subscribePush,
  takesKind,
  unsubscribePush,
  type NewPushSubscription,
  type PushKeys,
  type PushSubscription,
  type PushWriteOptions,
} from './notifications/subscriptions.ts'
export { deviceLabel } from './notifications/device.ts'
export type {
  FilmNotification,
  Notification,
  NotificationKind,
  NotificationTarget,
  SessionNotification,
} from './notifications/Notification.ts'
export {
  lastActivity,
  quietSessions,
  type QuietSession,
} from './sessions/quiet.ts'
export {
  groupStats,
  type ChosenReaction,
  type GroupChosenFilm,
  type GroupStats,
  type GroupStatsRequest,
  type GroupPeriod,
  type GroupSwap,
} from './stats/group/group-stats.ts'
export type { StatsCount } from './stats/group/tally.ts'
export type { SatisfactionPoint } from './stats/group/satisfaction.ts'
export type { BetHitRate } from './stats/group/bets.ts'
export type { PairStat } from './stats/group/compatibility.ts'
export {
  engineLayer,
  errorOutcome,
  makeEngine,
  type Engine,
  type EngineServices,
  type ErrorOutput,
  type Outcome,
  type RunOptions,
} from './runtime/Engine.ts'
export { TRAKT_REVOKED, type TraktConnection } from './sources/Trakt.ts'
export { Owner, ownerOf } from './runtime/Owner.ts'
export {
  ERROR_CODES,
  EngineError,
  engineError,
  type ErrorCode,
  type ErrorReason,
} from './runtime/EngineError.ts'
export {
  databasePath,
  Environment,
  SOURCE_KEY_VARIABLES,
  type ConfigName,
  type EnvironmentShape,
  type PathName,
  type SourceKeyVariable,
  type Vars,
} from './runtime/Environment.ts'
export { requestToday, Run } from './runtime/Run.ts'
export { TIME_ZONE, Today } from './runtime/Today.ts'
export { Weights } from './runtime/Weights.ts'
export { num, numOrNull, text, textOrNull } from './sqlite/row.ts'
export {
  kindOf,
  LINK_PREDICATE,
  linkOf,
  targetOf,
} from './sqlite/vocabulary.ts'
export {
  checkDatabase,
  missingDatabase,
  Sqlite,
  SqliteError,
  type Authorizer,
  type Connection,
  type ReadOptions,
  type Row,
  type RunResult,
  type TypedStatement,
} from './sqlite/Sqlite.ts'
export {
  ALERT_AFTER_FAILURES,
  authorOf,
  DataStore,
  ENGINE_AUTHOR,
  pushNow,
  pushStatus,
  storeAnswers,
  type Author,
  type DataStoreShape,
  type PushStatus,
  type WriteOptions,
} from './data/DataStore.ts'
export { GitError } from './data/git.ts'
export {
  formatMarkdown,
  parseMarkdown,
  readMarkdown,
  writeMarkdown,
  type Markdown,
} from './data/markdown.ts'
export { formatRating, readRating, type ReadRating } from './data/rating.ts'
export { accountLimits, type Limits } from './data/limits.ts'
export {
  isMapping,
  isPyDate,
  isPyFloat,
  isPyInt,
  isSequence,
  parseYaml,
  pyDate,
  pyIterate,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  stringifyYaml,
  yamlToJson,
  YamlError,
  type PyDate,
  type YamlMapping,
  type YamlScalar,
  type YamlValue,
} from './data/yaml.ts'
export {
  addItem,
  items,
  LEVELS,
  LINKS,
  removeItem,
  sameQuestion,
  seenLine,
  skipQuestion,
  SETUP_STEPS,
  SKIPS_TO_DROP,
  STATEMENT_REACTIONS,
  statementLine,
  type Adjustment,
  type GroupPick,
  type OpenQuestion,
  type Person,
  type Section,
  type SectionItem,
  type Seen,
  type SetupStep,
  type Statement,
  type StatementReaction,
  type Veto,
} from './people/Person.ts'
export {
  createPerson,
  decodePerson,
  decodePersonSync,
  encodePerson,
  PEOPLE_FOLDER,
  personFile,
  readPersonBySlug,
  readPeople,
  readVisiblePeople,
  readPerson,
  resolvePerson,
  savePerson,
  type NewPerson,
} from './people/people.ts'
export {
  watchlistAdd,
  watchlistRemove,
  type WatchlistAddInput,
  type WatchlistEntryJson,
  type WatchlistInput,
  type WatchlistResult,
} from './people/watchlist-edit.ts'
export type { WatchlistEntry } from './people/watchlist.ts'
export { personWatchlistOf, type WatchlistMark } from './people/watchlist-of.ts'
export {
  openQuestionJson,
  personCreate,
  personReport,
  personSeen,
  personState,
  personView,
  savePersonAndSync,
  seenJson,
  statementJson,
  vetoJson,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
  type NewPersonInput,
  type OpenQuestionJson,
  type PersonSummary,
  type PersonView,
  type RatingJson,
  type ReportResult,
  type SeenInput,
  type SeenJson,
  type SeenResult,
  type StatedResult,
  type StatementInput,
  type StatementJson,
  type VetoJson,
} from './people/actions.ts'
export {
  FAVORITES_MAX,
  favoritesSet,
  type FavoriteJson,
  type FavoritesSetInput,
} from './people/favorites.ts'
export {
  choiceSettings,
  choiceSettingsSet,
  type ChoiceSettingsInput,
  type ChoiceSettingsJson,
  type ChoiceSettingsSetInput,
} from './people/choice-settings.ts'
export {
  BONUSES,
  BOUNDS as CHOICE_SETTING_BOUNDS,
  SETTING_LINKS,
  type Bonus,
  type ChoiceSettings,
  type ChoiceValues,
  type Minimums,
} from './recommendation/choice-settings.ts'
export {
  childAges,
  childBirthYears,
  childBirthYearSet,
  type ChildBirthYearResult,
  type ChildBirthYearSetInput,
} from './people/child-age.ts'
export {
  NAME_MAX,
  personRename,
  type PersonRenameInput,
  type PersonRenameResult,
} from './people/rename.ts'
export {
  stremioAnswer,
  stremioConnect,
  stremioDisconnect,
  stremioOpened,
  stremioOwner,
  stremioQuestions,
  stremioStatus,
  type StremioAnswerInput,
  type StremioConnected,
  type StremioQuestion,
  type StremioStatus,
} from './stremio/stremio.ts'
export {
  isStremioCatalog,
  stremioCatalog,
  stremioCatalogs,
  type StremioCatalogEntry,
  type StremioCatalogKey,
  type StremioFilm,
} from './stremio/catalogs.ts'
export {
  DB_LINKS,
  DB_REACTIONS,
  DB_TAG_GROUPS,
  dbTarget,
  loadPerson,
  onlyGenre,
  questionId,
  ratingKindFromDb,
  reactionFromDb,
  reloadPeople,
  seenId,
  statedRating,
  statementId,
  syncPerson,
  targetLabel,
  vetoId,
  type StatementTable,
} from './people/facts.ts'
export {
  DDD_ATTRIBUTION,
  DDD_NAME,
  DoesTheDogDie,
  findTopic,
  type Topic,
  type Topics,
} from './sources/DoesTheDogDie.ts'
export { OMDB_NAME, Omdb, type OmdbRating } from './sources/Omdb.ts'
export {
  Fetch,
  SourceFailure,
  Transport,
  type SourceProfile,
} from './sources/Source.ts'
export { SourceCache, type CachedAnswer } from './sources/SourceCache.ts'
export {
  TMDB_ATTRIBUTION,
  TMDB_NAME,
  Tmdb,
  type Card,
  type Synopsis,
  type TmdbMovie,
} from './sources/Tmdb.ts'
export {
  JUSTWATCH_ATTRIBUTION,
  JUSTWATCH_NAME,
  serviceWithId,
  WATCH_PROVIDER_KINDS,
  type StreamingService,
  type WatchProvider,
  type WatchProviderKind,
  type WatchProviders,
} from './sources/WatchProviders.ts'
export {
  personQuestions,
  personSkip,
  personVeto,
  tagGroupLabel,
  type QuestionsResult,
  type SkipInput,
  type SkipResult,
  type VetoInput,
  type VetoResult,
} from './people/taste.ts'
export {
  PREVIEW_SIZE,
  previewLinkWeight,
  type LinkWeightPreview,
  type LinkWeightPreviewFilm,
  type LinkWeightPreviewInput,
} from './people/link-weight-preview.ts'
export { type NeverAgainVeto } from './people/never-again.ts'
export {
  personRemove,
  REMOVABLE,
  type Removable,
  type RemovedJson,
  type RemoveInput,
  type RemoveResult,
} from './people/remove.ts'
export {
  EDITABLE,
  personEdit,
  type Editable,
  type EditedJson,
  type EditInput,
  type EditResult,
} from './people/edit.ts'
export {
  swipeTutorialDone,
  swipeTutorialSeen,
  type SwipeTutorialInput,
  type SwipeTutorialResult,
} from './people/actions.ts'
export {
  setupGuide,
  skipSetupStep,
  type SetupGuide,
  type SetupGuideInput,
  type SetupStepState,
  type SkipSetupInput,
  type SkipSetupResult,
} from './people/setup.ts'
export { fewRatings, type FewRatingsRequest } from './people/rating-scale.ts'
export {
  peopleCounts,
  personDelete,
  personSessions,
  type PersonCounts,
  type PersonDeleteInput,
  type PersonDeleteResult,
  type PersonSession,
  type PersonSessions,
} from './people/directory.ts'
export {
  normalizeEmail,
  ownerByEmail,
  personByEmail,
  personByLoginSlug,
  type PersonLogin,
} from './people/logins.ts'
export {
  accountAccess,
  accountIdByEmail,
  accountLogin,
  signIn,
  type GoogleIdentity,
  type SignIn,
  type SignInOptions,
} from './people/accounts.ts'
export type { AccessRole, PersonAccess } from './data/accounts.ts'
export {
  claimByLink,
  claimLinkState,
  createClaimLink,
  readClaimLink,
  revokeClaimLinks,
  VALID_DAYS as CLAIM_LINK_DAYS,
  type ClaimByLink,
  type ClaimLink,
  type ClaimLinkClosed,
  type ClaimLinkRead,
  type ClaimLinkState,
} from './people/claim-link.ts'
export {
  personKeepers,
  removeKeeper,
  type Keeper,
  type RemoveKeeperInput,
} from './people/claim.ts'
export {
  accountDeletion,
  deleteMyAccount,
  type AccountDeletion,
  type DeletedAccount,
  type DeleteMyAccountInput,
} from './people/delete-account.ts'
export {
  grantAccess,
  revokeAccess,
  type AccessResult,
  type GrantAccessInput,
  type RevokeAccessInput,
} from './people/access.ts'
export {
  importLetterboxd,
  importLetterboxdRss,
  LETTERBOXD_KIND,
  LETTERBOXD_RSS_KIND,
  letterboxdReport,
  loadLetterboxd,
  personLetterboxdRows,
  reloadLetterboxd,
  reprocessLetterboxd,
  RESOLUTION_PATHS,
  type CountsByPath,
  type DiscardedItem,
  type FactCounts,
  type ImportItem,
  type LetterboxdImport,
  type LetterboxdImportInput,
  type LetterboxdReport,
  type LetterboxdReprocess,
  type LetterboxdRssImportInput,
  type QueueCandidate,
  type ReprocessedItem,
  type ResolutionPath,
} from './imports/letterboxd.ts'
export {
  confirmQueueItem,
  discardQueueItem,
  reopenQueueItem,
  viewQueue,
  viewQueueDetailed,
  type DetailedCandidate,
  type DetailedQueueItem,
  type DetailedQueueView,
  type QueueDecision,
  type QueueItem,
  type QueueRating,
  type QueueView,
} from './imports/letterboxd-queue.ts'
export {
  EXPORT_FILES,
  filmKey,
  readLetterboxdExport,
  RSS_FILE,
  type ExportFile,
  type LetterboxdRow,
} from './imports/letterboxd-export.ts'
export {
  readResolutions,
  RESOLUTIONS_PATH,
  saveResolutions,
  statusOf,
  textField,
  type Resolution,
  type Resolutions,
} from './imports/letterboxd-resolutions.ts'
export {
  fetchLetterboxdRss,
  letterboxdRssUrl,
  readLetterboxdRss,
  RSS_ORIGIN,
} from './imports/letterboxd-rss.ts'
export {
  importTvTime,
  type TvTimeImport,
  type TvTimeImportInput,
  type TvTimeOutside,
} from './imports/tvtime.ts'
export { storedImports, storeImport, type Stored } from './imports/stored.ts'
export { readUpload, type Upload } from './imports/upload.ts'
export { CsvDictReader, CsvError, type CsvRow } from './imports/csv.ts'
export { Zip, ZipError } from './imports/zip.ts'
export { zipStored } from './imports/zip-write.ts'
export {
  verifyAnswer,
  type Verification,
  type VerifyRequest,
} from './verify/verify.ts'
export { exportSource, type ExportSource } from './imports/export-source.ts'
export {
  readTraktExport,
  type TraktFilm,
  type TraktRow,
} from './imports/trakt-export.ts'
export {
  importTrakt,
  loadTrakt,
  reloadPersonTrakt,
  reloadTrakt,
  TRAKT_KIND,
  type TraktFactCounts,
  type TraktImport,
  type TraktImportInput,
  type TraktReport,
  type TraktUnresolved,
} from './imports/trakt.ts'
export {
  linkedTraktUser,
  syncAttendeesTrakt,
  syncTrakt,
  type TraktSync,
  type TraktSyncInput,
} from './imports/trakt-sync.ts'
export {
  traktWatchEdit,
  traktWatchRemove,
  type TraktWatchEditInput,
  type TraktWatchRemoveInput,
  type TraktWatchResult,
} from './imports/trakt-edit.ts'
export {
  importImdb,
  type ImdbFactCounts,
  type ImdbImport,
  type ImdbImportInput,
  type ImdbOutside,
} from './imports/imdb.ts'
export {
  importMappedCsv,
  PREVIEW_ROWS,
  type CsvDryRun,
  type CsvImported,
  type CsvImportInput,
  type CsvOutside,
  type CsvPreview,
  type PreviewRow,
  type PreviewStatus,
} from './imports/csv-mapped.ts'
export {
  importNetflix,
  type NetflixFactCounts,
  type NetflixImport,
  type NetflixImportInput,
} from './imports/netflix.ts'
export {
  CSV_FILE_KINDS,
  CSV_SCALES,
  type CsvFileKind,
  type CsvMapping,
  type CsvScale,
} from './imports/csv-mapped-file.ts'
export {
  importSimkl,
  type SimklFactCounts,
  type SimklImport,
  type SimklImportInput,
  type SimklReport,
  type SimklUnresolved,
} from './imports/simkl.ts'
export {
  personImports,
  type FilmSource,
  type ImportRecord,
  type PersonImports,
  type LeftOutFilm,
  type SourceFilms,
} from './imports/report.ts'
export {
  removeImport,
  type ImportRemoval,
  type ImportRemovalInput,
} from './imports/remove.ts'
export type { RatingChange, TasteChange } from './imports/taste-change.ts'
export { rebuild, type Rebuilt } from './rebuild/rebuild.ts'
export { schemaHash } from './rebuild/schema.ts'
export { SCHEMA_VERSION } from './rebuild/schema-version.ts'
export {
  update,
  type PinnedDump,
  type Updated,
  type UpdateProgress,
  type UpdateRequest,
} from './catalog/update.ts'
export {
  formatModelTags,
  MODEL_TAGS_RUBRIC,
  MODEL_TAGS_SOURCE,
  modelTagsPlan,
  parseModelTags,
  type ModelTagsInput,
  type ModelTagsRecord,
} from './catalog/model-tags.ts'
export {
  EMBEDDINGS_MODEL,
  embeddingsPlan,
  mergeEmbeddings,
  type EmbeddingVector,
} from './catalog/embeddings.ts'
export {
  tagLabels,
  tagLabelsPlan,
  type TagLabels,
} from './catalog/tag-labels.ts'
export { withDatabaseFile } from './sqlite/Sqlite.ts'
export { reloadData, type DataReload } from './data/reload.ts'
export { importData, type DataImported } from './data/import.ts'
export { exportData, type DataExported } from './data/export.ts'
export {
  allDocuments,
  writeDocuments,
  type StoredDocument,
} from './data/documents.ts'
export {
  nightlyBackup,
  nightlyDelay,
  type NightlyBackup,
} from './data/nightly.ts'
export {
  evaluate,
  evaluationsFolder,
  progressTo,
  type EvaluateRequest,
  type Evaluation,
  type EvaluationProgress,
  type OnlineMeasures,
} from './evaluation/evaluate.ts'
export type { Measures } from './evaluation/offline.ts'
export {
  makeAdminJobs,
  type AdminJob,
  type AdminJobs,
} from './evaluation/admin-jobs.ts'
export {
  replaySessions,
  type ReplayedFilm,
  type ReplaySummary,
  type SessionReplay,
  type SessionsReplay,
} from './evaluation/replay-sessions.ts'
export {
  BATCH as NEIGHBOR_BATCH,
  computeNeighbors,
  TOP_K as NEIGHBOR_TOP_K,
  type NeighborOptions,
  type NeighborPair,
} from './catalog/neighbors.ts'
export { countTags, reviewFacts } from './catalog/review.ts'
export {
  dumpYaml as dumpReportYaml,
  type ReportValue,
} from './evaluation/yaml.ts'
export {
  billboardText,
  type BillboardMarks,
  type BillboardState,
} from './billboard/text.ts'
export {
  answerBillboard,
  readReply,
  type BillboardReply,
  type BillboardReplyRequest,
  type FilmNote,
  type ReadMarks,
  type ReadReply,
  type ReplySeen,
} from './billboard/reply.ts'
export {
  billboard,
  billboardModel,
  chosenReactions,
  billboardPeople,
  imdbRatingLabel,
  showFilms,
  requestLabelParts,
  votesText,
  type Billboard,
  type BillboardDropped,
  type BillboardEarlier,
  type BillboardFilm,
  type ChildRating,
  type BillboardLine,
  type BillboardNotes,
  type BillboardPrediction,
  type BillboardChosen,
  type BillboardReaction,
  type BillboardPerson,
  type BillboardRequest,
  type BillboardRequestInput,
  type BillboardResult,
  type BillboardSection,
  type BillboardTonight,
  type BillboardAskRequest,
} from './billboard/model.ts'
export type {
  BillboardRemoved,
  BillboardRemovedFilm,
} from './billboard/removed.ts'
export {
  RATING_QUEUE_LIMIT,
  RATING_QUEUE_LIMIT_MAX,
  RATING_SCREEN_SOURCE,
  personRate,
  personRatingsOf,
  personRatingOf,
  type CurrentRating,
  type PersonRatingOfRequest,
  personSeenOf,
  ratingQueue,
  type GivenRating,
  type PersonRatingsOfRequest,
  type PersonRateInput,
  type PersonRateResult,
  type SeenMark,
  type QueueFilm,
  type RatingQueue,
  type RatingQueueRequest,
} from './people/rating.ts'
export {
  ratingProgress,
  type RatingProgress,
  type RatingProgressRequest,
} from './people/rating-progress.ts'
export {
  recordSeenBatch,
  SEEN_CHECK_SOURCE,
  type SeenBatchInput,
  type SeenBatchResult,
  type SeenFilm,
} from './people/seen-batch.ts'
export {
  answerSeenCheck,
  type SeenCheckAnswer,
  type SeenCheckAnswered,
} from './sessions/seen-check-answer.ts'
export {
  seenCheck,
  SEEN_CHECK_FILMS,
  type SeenCheck,
  type SeenCheckFilm,
  type SeenCheckPerson,
  type SeenCheckSaga,
} from './sessions/seen-check.ts'
export {
  asksRequest,
  REFUSED_VERSIONS,
  sessionAsksRequest,
} from './sessions/ask-request.ts'
export {
  tasteSummary,
  type TasteSummary,
  type TasteSummaryRequest,
} from './people/taste-summary.ts'
export {
  personCompatibility,
  type Compatibility,
  type CompatibilityFilm,
  type CompatibilityRequest,
  type PairCompatibility,
} from './people/compatibility.ts'
export type {
  TasteAnalysis,
  TasteFilm,
  TasteItem,
} from './people/taste-analysis.ts'
export {
  personStats,
  type PersonStats,
  type PersonStatsRequest,
  type StatsKind,
  type StatsList,
  type StatsTabs,
} from './stats/person-stats.ts'
export type { FilmListProgress } from './stats/progress/film-lists.ts'
export type {
  FinishedShowStat,
  StatsShow,
  StatsShows,
} from './stats/sections/shows.ts'
export {
  compareStats,
  type CompareSide,
  type CompareStats,
  type CompareStatsRequest,
} from './stats/compare.ts'
export type {
  FilmSet,
  StatsAudience,
  StatsPeriod,
  Viewing,
} from './stats/film-set.ts'
export {
  publicStats,
  publicYearInReview,
  type PublicStats,
  type PublicStatsInput,
  type PublicYearInReview,
  type PublicYearInReviewInput,
} from './stats/public.ts'
export {
  yearInReview,
  yearsInReview,
  type ReviewChoice,
  type ReviewViewing,
  type YearInReview,
  type YearInReviewRequest,
  type YearStory,
} from './stats/year-in-review.ts'
export {
  groupYearInReview,
  groupYearsInReview,
  type GroupReviewChoice,
  type GroupReviewWho,
  type GroupYearInReview,
  type GroupYearInReviewRequest,
} from './stats/year-in-review-group.ts'
export type { StatsTotals } from './stats/sections/totals.ts'
export type { RatingBucket, StatsRatings } from './stats/sections/ratings.ts'
export type { StatsDecade } from './stats/sections/decades.ts'
export type {
  StatsCalendar,
  StatsCalendarTitles,
  StatsDay,
  StatsMonth,
  StatsStreak,
  StatsWeek,
} from './stats/sections/calendar.ts'
export type { StatsFilm, StatsItem, StatsRanking } from './stats/ranking.ts'
export type { StatsCrew } from './stats/sections/crew.ts'
export type { WatchedFilm } from './stats/sections/most-watched.ts'
export type { CrowdFilm, StatsCrowd } from './stats/sections/crowd.ts'
export {
  markEpisodes,
  progress,
  showEpisodes,
  unmarkEpisode,
  unmarkEpisodes,
  type EpisodeJson,
  type FinishedShow,
  type MarkEpisodesInput,
  type MarkEpisodesResult,
  type ProgressResult,
  type ShowEpisodesResult,
  type ShowProgress,
  type UnmarkEpisodeInput,
  type UnmarkEpisodeResult,
  type UnmarkEpisodesInput,
  type UnmarkEpisodesResult,
} from './episodes/actions.ts'
export {
  expandSeed,
  SEED_EXPANSION,
  SEED_GRID_SIZE,
  SEED_PICKS_MAX,
  seedGrid,
  type ExpandSeedRequest,
  type SeedGrid,
  type SeedGridRequest,
  type SeedGridFilters,
  type SeedTileOrigin,
  type SeedTile,
  warmSeedGrids,
} from './recommendation/seed-grid.ts'
export {
  canSee,
  isPublic,
  profileTarget,
  visibilityFor,
  type SocialItem,
  type Viewer,
  type ViewAs,
  type Visibility,
} from './social/visibility.ts'
export {
  publicProfile,
  setProfilePublic,
  setShowHistory,
  type PublicProfile,
  type PublicProfileInput,
  type SetProfilePublicInput,
  type SetProfilePublicResult,
  type SetShowHistoryInput,
  type SetShowHistoryResult,
} from './social/profile.ts'
export {
  profileWatched,
  WATCHED_PAGE_SIZE,
  type ProfileWatchedInput,
  type ProfileWatchedPage,
  type SessionPick,
  type WatchedMark,
} from './social/watched.ts'
export {
  sessionWatchPrivacy,
  type SessionWatchPrivacyInput,
  type SessionWatchPrivacyResult,
} from './social/session-watch.ts'
export {
  HISTORY_PAGE_SIZE,
  history,
  historyWatch,
  type HistoryWatchInput,
  type HistoryInput,
  type HistoryItem,
  type HistoryPage,
  type HistorySource,
  type HistorySourceKind,
} from './social/history.ts'
export {
  watchedMark,
  type WatchedMarkInput,
  type WatchedMarkPage,
} from './social/watched-page.ts'
export { WRITEUP_MAX } from './people/watch.ts'
export {
  listClone,
  listCreate,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  type FilmListItemInput,
  type FilmListItemJson,
  type FilmListJson,
  type ListCreateInput,
  type ListEditInput,
  type ListGetInput,
  type ListsOfInput,
} from './social/lists.ts'
export {
  heart,
  unheart,
  type HeartInput,
  type HeartResult,
} from './social/hearts.ts'
export {
  COMMENT_MAX,
  COMMENT_PAGE_SIZE,
  comment,
  commentEdit,
  commentRemove,
  publicComments,
  type CommentEditInput,
  type CommentInput,
  type CommentPage,
  type CommentRemoveInput,
  type CommentRemoveResult,
  type CommentsInput,
  type PublicCommentJson,
} from './social/comments.ts'
export type { PublicComment } from './social/comment-file.ts'
export {
  socialCounts,
  type SocialCount,
  type SocialCountsInput,
} from './social/social-counts.ts'
export { socialTarget } from './social/targets.ts'
export {
  importDayTarget,
  importDayTargetParts,
  watchedTarget,
  watchedTargetParts,
} from './social/target-names.ts'
export {
  historyDay,
  type HistoryDay,
  type HistoryDayInput,
} from './social/history-day.ts'
export {
  FOLLOW_PAGE_SIZE,
  follow,
  followers,
  following,
  unfollow,
  type FollowInput,
  type FollowList,
  type FollowListInput,
  type FollowPerson,
  type FollowResult,
} from './social/follows.ts'
export {
  everyoneFollows,
  openEveryProfile,
  trimKeepers,
  type EveryoneFollowed,
  type KeepersTrimmed,
  type OneOffInput,
  type ProfilesOpened,
  type TrimKeepersInput,
} from './social/everyone.ts'
export {
  FLAG_REASONS,
  FLAG_STATUSES,
  FLAG_TEXT_MAX,
  block,
  dismissFlag,
  flag,
  flags,
  hide,
  profileHide,
  unblock,
  unhide,
  type BlockInput,
  type BlockResult,
  type DismissFlagInput,
  type DismissFlagResult,
  type Flag,
  type FlagInput,
  type FlagReason,
  type FlagResult,
  type FlagStatus,
  type FlagsInput,
  type HideInput,
  type HideResult,
  type ProfileHideInput,
  type UnhideInput,
} from './social/moderation.ts'
export {
  blocking,
  flagQueue,
  type BlockedPerson,
  type FlagView,
} from './social/moderation-views.ts'
export {
  FEED_PAGE_SIZE,
  feed,
  type FeedCompany,
  type FeedFilm,
  type FeedInput,
  type FeedItem,
  type FeedList,
  type FeedPage,
  type FeedPerson,
  type FeedWatch,
} from './social/feed.ts'
export {
  POPULAR_DAYS,
  PUBLIC_REVIEWS_PAGE_SIZE,
  publicWriteups,
  type PublicWriteup,
  type WriteupWatch,
  type PublicWriteupsInput,
  type PublicWriteupsPage,
} from './social/public-writeups.ts'
export {
  FOLLOW_SUGGESTION_LIMIT,
  PROFILE_SEARCH_LIMIT,
  PROFILE_SEARCH_MIN,
  followSuggestions,
  searchProfiles,
  type FollowSuggestion,
  type FollowSuggestionsInput,
  type ProfileMatch,
  type SearchProfilesInput,
} from './social/people-search.ts'
export {
  LISTS_WITH_FILM_PAGE_SIZE,
  listsWithFilm,
  type ListWithFilm,
  type ListsWithFilm,
  type ListsWithFilmInput,
} from './social/lists-with-film.ts'
export {
  FAVORITED_BY_MAX,
  favoritedBy,
  type FavoritedBy,
  type FavoritedByInput,
} from './social/favorited-by.ts'
export {
  friendsWatched,
  type FriendEntry,
  type FriendWatched,
  type FriendsWatched,
  type FriendsWatchedInput,
} from './social/friends-watched.ts'
