// Every way into the site, and whose it is (#3676): `acting` is an ordinary page or write, of the Pessoa whose profile
// is in use; `signed` takes who signed in with Google, in her own profile; `login` answers the same of who signed in
// whatever profile is open; `public` asks no login of the browser. A new one is listed here, or this fails.
//
// The lists say what may be opened to someone else's profile, and the code what is. Everything is strict until it opts
// in: a server function by `profileMiddleware`, a form by `actingIdentity`, a raw route by `currentActor`.

import { readdirSync, readFileSync } from 'node:fs'
import { posix, join } from 'node:path'
import { expect, test } from 'vite-plus/test'

const WAYS = {
  /** Takes who signed in: in a profile someone else opened, refused. */
  signed: [
    // Everything she takes away or brings back whole.
    '/meus-dados.zip',
    '/exportar/imdb.csv',
    '/exportar/letterboxd.csv',
    '/exportar/letterboxd-watchlist.csv',
    '/exportar/letterboxd-lista.csv',
    'readRestorePreview',
    'restoreMutation',
    // Her Conta: deleting it, the sign-up step, what waits for her Google.
    'readAccountDeletion',
    'readConsentAccountDeletion',
    'deleteAccount',
    'readConsentStep',
    'readGoogleWait',
    'POST /auth/confirmar',
    'POST /auth/aceite',
    'POST /auth/perfil',
    'POST /auth/pin',
    // Outside apps: codes, connections, the connected services (their addresses), a device.
    'GET /oauth/authorize',
    'POST /oauth/authorize',
    'GET /oauth/device',
    'POST /oauth/device',
    // Public film listings do not carry a borrowed child's age limit.
    'readCinemaSchedules',
    'readCinemaMatches',
    'readFilmCinemaMatches',
    'refreshSeats',
    'readConnections',
    'disconnectMutation',
    'readServicesPage',
    'connectPath',
    'callbackPath',
    'disconnectPath',
    'SERVICES_SYNC',
    'SERVICES_ANSWER',
    'SERVICES_UNDO',
    'SERVICES_DISMISS',
    'SERVICES_CREATE',
    'tvMutation',
    '/api/tv/aprovar',
    // Handing a Pessoa over by a link.
    'readClaimKeeperPage',
    'claimKeeperActionMutation',
    // The PIN, and the Casa's password and link, which outlive the profile.
    '/api/casa/pin',
    '/api/casa/salvar',
    '/api/casa/senha',
    '/api/casa/compartilhar',
    '/api/casa/cancelar',
    // A new Casa, which outlives the profile too.
    'readNewHousehold',
    'householdCreateMutation',
    // This browser's Avisos, and what it may report.
    'readPushSettings',
    '/avisos/inscricao',
    'readFailureReportChoice',
    'saveFailureReportChoice',
    '/api/falhas',
    // Operações and what an admin does.
    '/operacoes/relatorio.md',
    'operationsActionMutation',
    'playbackToggleMutation',
    'readPushAlert',
    'readFlagsQueue',
    'readOperationsPage',
    'readEvaluationPanel',
    'readReplayJob',
    'readPlaybackHouseholds',
    'readAddonStatuses',
    'readFailures',
    'readPageSpeeds',
    'askPlaybackReport',
    'readFailure',
    'readFailureReport',
    'readPlatformKeys',
    'readPlatformKeyStatuses',
    'platformKeyMutation',
  ],
  /** An ordinary page or write: of the profile in use once it opts in. The
   * engine still refuses there what takes a sign-in: an access grant, a
   * keeper, deleting a Pessoa or a Casa, an admin's moderation. */
  acting: [
    // content/catalog-search.ts
    'readCatalogSearch',
    // content/edits.ts
    'post',
    // content/facet-page.ts
    'readFacetPage',
    // content/favorites.ts
    'readFavoriteTitles',
    // content/full-crew.ts
    'readFullCrew',
    // content/film-releases.ts
    'readFilmReleases',
    // content/other-titles.ts
    'readOtherTitles',
    // content/other-videos.ts
    'readOtherVideos',
    // content/film-page.ts
    'readContentNotes',
    'readSearchCovers',
    'readTitleBundle',
    'readSimilarTitles',
    'readSimilarThemes',
    'readFilmLists',
    'readPredictionBreakdown',
    'readNamePage',
    'readWatchedPage',
    'readArrivalsPage',
    'readFeedPage',
    'readMyHistory',
    'readProfileHistory',
    'readWriteupsPage',
    'removeEpisode',
    // content/follow.ts
    'followMutation',
    // content/friend-invite.ts
    'readFriendInvite',
    'makeFriendInvite',
    'cancelFriendInvite',
    'readInviter',
    'acceptOpenedInvite',
    // content/calendar.ts
    'readCalendar',
    // content/show-action.ts
    'showActionMutation',
    // content/gallery.ts
    'readGallery',
    'readExploreLanding',
    'readGalleryCount',
    'readTagMenu',
    'readTagsFound',
    'readNominationSessions',
    'readRatingMode',
    'readHomeShelves',
    'readShelfPage',
    'readOwnerSagaCards',
    'readOwnerSagaFilms',
    'readReleases',
    'filmActionMutation',
    'nominateFromGalleryMutation',
    // content/household-collection.ts
    'readHouseholdSeen',
    'readHouseholdShows',
    'readHouseholdStats',
    'readDefaultsChoices',
    'readHouseholdsList',
    'readKeyRequestPlaces',
    'readHouseholdPage',
    'readHouseholdServiceStatus',
    'readReactions',
    // content/import-actions.ts
    'queueActionMutation',
    'animeListMutation',
    'importActionMutation',
    // content/lists.ts
    'readMyLists',
    'readListEditor',
    'readPublicList',
    'householdActionMutation',
    'householdCollectionMutation',
    'householdListMutation',
    'householdDefaultsMutation',
    'householdShowsMutation',
    'linkListMutation',
    'cloneList',
    'historyMutation',
    'moderationActionMutation',
    'profileSwitchMutation',
    'showHistoryMutation',
    // content/owner.ts
    'readOwner',
    // content/profile-reads.ts
    'readPeopleSearch',
    'readFriendsLanding',
    'readProfilePage',
    'readHistoryWatchPage',
    'readYou',
    'readProfileSwitch',
    'readFollowState',
    'readFollowList',
    'readMyModeration',
    // content/people-mutations.ts
    'setupSkipMutation',
    'personActionMutation',
    'personCreateMutation',
    'rateModeMutation',
    'choiceSettingsMutation',
    'audioProfileMutation',
    'avatarMutation',
    'titleNamesMutation',
    'programsMutation',
    'rateMutation',
    'ownerSagaMutation',
    // content/people.ts
    'readImportsPage',
    'readQueue',
    'previewCsvFile',
    'readPeopleList',
    'readPersonPage',
    'readMyStart',
    'readShows',
    'readRatingQueue',
    'readFilmCard',
    'readMyRatings',
    'readMyPrograms',
    'readChoiceSettings',
    'readAudioProfile',
    'readLinkWeightPreview',
    'readSeedGrid',
    'readSeedExpansion',
    'readSeedCovers',
    // content/poster-mark.ts
    'readPosterMark',
    // content/reactions.ts
    'reactionsMutation',
    'readEpisodeComments',
    // content/season-previews.ts
    'readRemoteTitle',
    'readSeason',
    // content/show-parts.ts
    'readShowParts',
    // content/session-link.ts
    'readSessionLink',
    'readLinkSeenCheck',
    'markSwipeTutorial',
    'readVoteDeck',
    'saveVoteNo',
    'readVoteBatch',
    'readNominateSearch',
    'nominateMutation',
    'votesMutation',
    // content/session-mutations.ts
    'attendeeEditMutation',
    'sessionDeletionMutation',
    'sessionEditCountMutation',
    'sessionEditMutation',
    'reopenMutation',
    'sessionCountMutation',
    'sessionRequestMutation',
    'sessionPrepareMutation',
    'feedbackActionMutation',
    'phoneVotesMutation',
    'tonightMutation',
    'pairwiseDecisionMutation',
    'replyMutation',
    // content/sessions.ts
    'readSessions',
    'readToldSession',
    'readHomeLanding',
    'repeatSession',
    'readStaleSessions',
    'readRequestOptions',
    'readNewSessionDraft',
    'readRepeatDraft',
    'readHouseholdDraft',
    'readSessionPage',
    'readSessionNote',
    'readSurprise',
    'readSessionEdit',
    'readPhoneDeal',
    'readNominateCheck',
    'readOwnerNominateCheck',
    'readFeedbackPage',
    'readFeedbackCorrection',
    // content/stats.ts
    'readGroupStatsPage',
    'readGroupYearInReviewPage',
    'readStatsPage',
    'readStatsTitles',
    'readStatsEntries',
    'readComparePage',
    'readYearInReviewPage',
    'readPublicStatsPage',
    'readPublicStatsTitles',
    'readPublicStatsEntries',
    'readPublicYearInReviewPage',
    // content/title-news.ts
    'readTitleNews',
    // content/title-writeups.ts
    'readTitleWriteups',
    // content/outside-reviews.ts
    'readOutsideReviews',
    // content/to-watch.ts
    'readToWatch',
    'readTracking',
    'saveTracking',
    // Routes of their own
    '/api/video/$token',
    // Also a device's or a Chromecast's, by its own proof (#5884).
    '/api/legendas/i-{$id}.vtt',
    '/u/$handle/retrospectiva/$ano/imagem.png',
    // The player, and the phone beside it
    '/api/tv/controle',
    '/api/tv/impressao',
    '/api/tv/PERSONAL_ACTIONS',
    '/api/tv/transmissao',
  ],
  /** Of the login alone, the same in any profile and with none open. It is the
   * way out of a profile, so it cannot refuse in one as `signed` does; and it
   * gives nothing of the one in use. Only what the menu shows whoever holds the
   * browser belongs here. */
  login: [
    // The faces of her Casas, to change to or to go on with (#3678).
    'readProfileFaces',
  ],
  /** Of whoever is in the Casa (#4068): the Conta that signed in, whatever
   * profile is open, or a browser that entered by the Casa's password. Only
   * putting a TV in that Casa belongs here. */
  inCasa: ['readTvHouseholds', 'tvConfirmMutation'],
  /** Asks no login of the browser: a visitor's page, a link with its own key,
   * a shared browser's cookie, a token, or the login itself. */
  public: [
    // The image of a reason's card: only ids the Catálogo has (#4527).
    '/imagem/$id',
    'readExplorePreview',
    'readCredits',
    'readTvKinds',
    'readTitlePreview',
    'readNamePosters',
    'readNameBiography',
    'readFilterItems',
    'readTagSearch',
    'readReleasesPreview',
    'readClaimPage',
    'quickReactionImportMutation',
    'guestImportMutation',
    'readNotices',
    'linkSagaMutation',
    'linkSeenCheckMutation',
    'readPairwise',
    'previewGuestCsv',
    'readGuestSagas',
    'readGuestSagaFilms',
    'joinCodeMutation',
    'guestJoinMutation',
    'pairwiseAnswerMutation',
    'groupPickMutation',
    'readQuickReaction',
    'readQuickReactionTaste',
    'quickReactionMutation',
    'changeTitle',
    'changeHistory',
    'readCasaTags',
    'lookupOptions',
    'count',
    'readSharedHousehold',
    'readSiteOrigin',
    // A mark of the login that opens nothing and names nobody (ADR 0010).
    'readAccess',
    'readProfilePreview',
    'readListPreview',
    'readVisitorHome',
    // Routes of their own
    '/controle',
    'GET /tv',
    'GET /receptor',
    '/saude',
    '/abrir-na-tv',
    '/apk',
    '/.well-known/assetlinks.json',
    '/app/atualizacao',
    '/avatares/$',
    '/avisos/chave',
    '/cartao/como-foi.jpg',
    '/cartao/explorar.jpg',
    '/cartao/finder.jpg',
    '/cartao/historico.jpg',
    '/cartao/lancamentos.jpg',
    '/cartao/sessao.jpg',
    '/participar/avisos',
    '/api/legendas/$file',
    '/api/pessoal/$action',
    '/cartao/filme/{$id}.jpg',
    '/cartao/nome/{$id}.jpg',
    '/cartao/perfil/{$handle}.jpg',
    '/cartao/serie/{$id}.jpg',
    '/app/atualizacao/arquivos/$',
    '/cartao/lista/$handle/{$id}.jpg',
    // The login itself, and an app's own calls
    'GET /auth/google',
    'GET /auth/callback',
    'GET /auth/app',
    'POST /auth/logout',
    'GET /.well-known/oauth-authorization-server',
    'POST /oauth/register',
    'POST /oauth/token',
    'POST /oauth/revoke',
    'POST /oauth/device_authorization',
    'GET SIGN_IN_RETURN',
    'GET RETURN_PAGE',
    '/mcp',
    '/api/velocidade',
    // A shared browser's cookie, a device's token, or the Casa's password
    '/api/casa/PERSONAL_ACTIONS',
    '/api/casa/sessao-contar',
    '/api/casa/escolher',
    '/api/casa/preparar',
    '/api/casa/trocar',
    '/api/casa/desbloquear',
    '/api/casa/entrar',
    '/api/casa/sair',
    '/api/casa/convite',
    '/api/casa/aceitar',
    '/api/tv/administrar',
    '/api/tv/codigo',
    '/api/tv/convite',
    // By a Chromecast's grant, which takes no login (#4029)
    '/api/tv/desfecho',
    // The Cast receiver exchanges a one-time code for that grant without a browser login.
    '/api/tv/receber',
  ],
}

// --- what the code has ----------------------------------------------------------

const SOURCE = join(import.meta.dirname, '..')

const without = (text: string) =>
  text.replaceAll(/\/\*[\s\S]*?\*\//g, '').replaceAll(/^\s*\/\/.*$/gm, '')
const sources = new Map(
  readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.|storybook\//.test(file),
    )
    .map((file) => [file, without(readFileSync(join(SOURCE, file), 'utf8'))]),
)
const source = (file: string) => {
  const text = sources.get(file)
  if (text === undefined) throw new Error(`no ${file}`)
  return text
}

type Declared = { name: string; body: string }
/** What each file declares at its top, with its text up to the next one. */
const declared = (text: string): Declared[] =>
  text
    .split(
      /^(?=(?:export )?(?:default )?(?:async )?(?:const|let|function|class|type) )/m,
    )
    .flatMap((body) => {
      const name = /(?:const|let|function|class) (\w+)/.exec(
        body.split('\n', 1)[0]!,
      )?.[1]
      return name === undefined ? [] : [{ name, body }]
    })

/** A module's file, or null for one outside content/ and platform/. */
const moduleOf = (from: string, specifier: string) => {
  const file = specifier.startsWith('#/')
    ? specifier.slice(2)
    : posix.join(posix.dirname(from), specifier)
  return /^(?:content|platform)\//.test(file)
    ? (['.ts', '.tsx'].map((end) => file + end).find((f) => sources.has(f)) ??
        null)
    : null
}

const files = new Map(
  [...sources].map(([file, text]) => {
    const imported = new Map<string, string>()
    for (const [, names = '', specifier = ''] of text.matchAll(
      /^(?:im|ex)port \{([^}]*)\} from '([^']+)'/gm,
    )) {
      const module = moduleOf(file, specifier)
      for (const name of module ? names.split(',') : []) {
        const [own = '', as = own] = name.trim().split(' as ')
        imported.set(as, `${module}#${own}`)
      }
    }
    const own = new Map(declared(text).map(({ name, body }) => [name, body]))
    return [file, { imported, own }]
  }),
)

/** What `name` is where `text` of `file` says it, as `file#name`. */
function resolved(file: string, name: string, loaded: readonly string[]) {
  const { imported, own } = files.get(file)!
  if (own.has(name)) return `${file}#${name}`
  const from = loaded.find((module) => {
    const it = files.get(module)!
    return it.own.has(name) || it.imported.has(name)
  })
  return from ? `${from}#${name}` : imported.get(name)
}

/** What `text` of `file` can come to call in content/ and platform/. */
function reached(file: string, text: string) {
  const names = new Set<string>()
  const read = [{ file, text }]
  for (let next = read.pop(); next !== undefined; next = read.pop()) {
    const at = next.file
    const loaded = [...next.text.matchAll(/import\(\s*'([^']+)'/g)]
      .map(([, specifier]) => moduleOf(at, specifier!))
      .filter((module) => module !== null)
    // A property is not a name of the file: `caller.identity`.
    for (const [name] of next.text.matchAll(
      /(?<![.\w'])[a-zA-Z]\w+\b(?!['?]?:)/g,
    )) {
      const found = resolved(at, name, loaded)
      if (found === undefined || names.has(found)) continue
      names.add(found)
      const [from = '', own = ''] = found.split('#')
      const it = files.get(from)!
      const body = it.own.get(own)
      const again = it.imported.get(own)
      if (body !== undefined) read.push({ file: from, text: body })
      else if (again !== undefined) read.push({ file: from, text: own })
    }
  }
  return names
}
const OWNERS = 'platform/owners.ts'
const STRICT = [
  'content/owner.ts#ownerMiddleware',
  'platform/form-post.ts#identity',
  `${OWNERS}#currentOwner`,
  `${OWNERS}#currentRightsHolder`,
  `${OWNERS}#currentConsent`,
  'platform/service-pages.ts#visitorOf',
]
const OPENED = [
  'content/owner.ts#profileMiddleware',
  'platform/form-post.ts#actingIdentity',
  `${OWNERS}#currentActor`,
  `${OWNERS}#currentProfile`,
]
const LOGIN = [`${OWNERS}#currentLogin`]

/** The text of each way in, by how the lists call it. */
const found = new Map<string, { file: string; text: string }>()
for (const [file, text] of sources) {
  for (const { name, body } of declared(text))
    if (body.includes('createServerFn(')) found.set(name, { file, text: body })
  if (/^routes\/.*\.tsx?$/.test(file) && /^\s*server: \{/m.test(text)) {
    const path = /createFileRoute\(\s*'([^']+)'/.exec(text)?.[1]
    if (path === undefined) throw new Error(`no path in ${file}`)
    found.set(path, { file, text })
  }
}

const families = new Set(['/api/casa/$action', '/api/tv/$action'])

/** What `file` declares as `name`. */
const bodyOf = (file: string, name: string) => {
  const body = files.get(file)?.own.get(name)
  if (body === undefined) throw new Error(`no ${name} in ${file}`)
  return body
}
const every = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map((match) => match.slice(1).find(Boolean)!)

/** The actions of a route that takes many, by what its code compares. */
const actions = () => {
  const compared = /action [!=]== '([^']+)'|(PERSONAL_ACTIONS)/g
  const casa = every(
    bodyOf('platform/households.ts', 'serveHouseholdLogin').replaceAll(
      'personalAction(',
      'PERSONAL_ACTIONS(',
    ),
    compared,
  )
  const tv = every(
    (
      bodyOf('platform/households.ts', 'serveTv') +
      source('routes/api/tv/$action.ts')
    ).replaceAll('personalAction(', 'PERSONAL_ACTIONS('),
    compared,
  )
  const share = every(
    bodyOf('content/household-share.ts', 'HOUSEHOLD_SHARE_ACTIONS'),
    /'([^']+)'/g,
  )
  const picker = every(
    bodyOf('platform/households.ts', 'PICKER_ACTIONS'),
    /\['([^']+)', \w+\]/g,
  )
  return [
    ...[...casa, ...share, ...picker].map((action) => `/api/casa/${action}`),
    ...tv.map((action) => `/api/tv/${action}`),
  ]
}

/** What `server.ts` answers before the app. */
const OWN_ROUTES = {
  handleAuthRequest: () =>
    every(source(OWNERS), /^ +'(\w+ \/auth\/[^']+)': /gm),
  handleServiceRequest: () => [
    'connectPath',
    'callbackPath',
    'disconnectPath',
    'SERVICES_SYNC',
    'SERVICES_ANSWER',
    'SERVICES_UNDO',
    'SERVICES_DISMISS',
    'SERVICES_CREATE',
  ],
  handleMcpRequest: () => [
    '/mcp',
    ...every(source(OWNERS), /^ +'(\w+ \/(?:oauth|\.well-known)\/[^']+)': /gm),
    ...every(source(OWNERS), /^ +\[`GET \$\{(\w+)\}`\]/gm).map(
      (path) => `GET ${path}`,
    ),
  ],
  // Only sends a page to `/aceite`, whoever's it is.
  consentGate: () => [],
  // The page of a TV's browser, for who is signed out (#4024), and the one a
  // Chromecast opens (#4029).
  tvPage: () => ['GET /tv', 'GET /receptor'],
  handleFailureReports: () => ['/api/falhas'],
  handlePageSpeed: () => ['/api/velocidade'],
}

test('every way in is listed once, as acting, signed, login or public', () => {
  // None is written in a way this does not read.
  const written = [...sources.values()].flatMap((text) =>
    every(text, /(createServerFn\()/g),
  )
  const functions = [...found.keys()].filter((name) => !name.startsWith('/'))
  expect(functions).toHaveLength(written.length)
  expect(
    every(bodyOf('server.ts', 'ownRoute'), /=>\s+(\w+)\(r|^ {4}(\w+),$/gm),
  ).toEqual(Object.keys(OWN_ROUTES))
  const services = source('platform/service-pages.ts')
  expect([
    ...every(
      bodyOf('platform/service-pages.ts', 'handleServiceRequest'),
      /[[ ](\w+Path)\(id\)/g,
    ),
    ...every(every(services, /^const FORMS = \[([^\]]+)\]/gm)[0]!, /(\w+)/g),
  ]).toEqual(OWN_ROUTES.handleServiceRequest())

  const there = new Set([
    ...[...found.keys()].filter((name) => !families.has(name)),
    ...actions(),
    ...Object.values(OWN_ROUTES).flatMap((paths) => paths()),
  ])
  const listed = Object.values(WAYS).flat()
  expect(listed.toSorted()).toEqual([...there].toSorted())
})

test('what is signed never opens to another profile, and what is public asks no login', () => {
  const asks = (names: readonly string[], helpers: readonly string[]) =>
    names.filter((name) => {
      const way = found.get(name)
      if (!way) return false
      const reach = reached(way.file, way.text)
      return helpers.some((helper) => reach.has(helper))
    })
  const known = (names: readonly string[]) =>
    names.filter((name) => found.has(name))
  expect(asks(WAYS.signed, OPENED)).toEqual([])
  expect(asks(WAYS.signed, STRICT)).toEqual(known(WAYS.signed))
  expect(asks(WAYS.acting, OPENED)).toEqual(known(WAYS.acting))
  expect(asks(WAYS.acting, STRICT)).toEqual([])
  expect(asks(WAYS.login, [...STRICT, ...OPENED])).toEqual([])
  expect(asks(WAYS.login, LOGIN)).toEqual(known(WAYS.login))
  for (const others of [WAYS.signed, WAYS.acting])
    expect(asks(others, LOGIN)).toEqual([])
  const APPROVER = [`${OWNERS}#tvApprover`]
  expect(asks(WAYS.inCasa, APPROVER)).toEqual(known(WAYS.inCasa))
  expect(asks(WAYS.inCasa, [...STRICT, ...OPENED, ...LOGIN])).toEqual([])
  for (const others of [WAYS.signed, WAYS.acting, WAYS.login, WAYS.public])
    expect(asks(others, APPROVER)).toEqual([])
  expect(asks(WAYS.public, [...STRICT, ...OPENED, ...LOGIN])).toEqual([])
})

test('what the phone does as her own Conta alone, and what a TV does with her approval, are listed', () => {
  // `/api/pessoal/<action>`, closed to a profile that a device opened.
  const SIGNED_IN_THE_APP = [
    'autorizar-perfil',
    'casa',
    'diagnostico',
    'exportar',
    'pacote',
    'relatorios',
    'servico',
    'servicos',
    'site',
  ]
  const personal = 'platform/finder-personal.ts'
  const named = new Map(
    [...source(personal).matchAll(/^const ([A-Z_]+) = '([^']+)'$/gm)].map(
      ([, name, value]) => [name!, value!],
    ),
  )
  const writes = every(
    bodyOf(personal, 'isWrite'),
    /^\s+(?:'([^']+)'|([A-Z_]+)),$/gm,
  ).map((name) => named.get(name) ?? name)
  const open = every(bodyOf(personal, 'OPEN_TO_CASA'), /'([^']+)'/g)
  const closedReads = every(
    bodyOf(personal, 'opensToCasa'),
    /action !== ([A-Z_]+)/g,
  ).map((name) => named.get(name)!)
  expect(
    [
      ...writes.filter((action) => !open.includes(action)),
      ...closedReads,
    ].toSorted(),
  ).toEqual(SIGNED_IN_THE_APP)
  // `/api/tv/administrar`: her connected services (#4231).
  expect(
    every(
      readFileSync(join(SOURCE, '../server/tv-services.ts'), 'utf8').match(
        /const STEPS = \[[^\]]+\]/,
      )![0],
      /'([^']+)'/g,
    ),
  ).toEqual(['servico-lista', 'servico-codigo', 'servico-espera'])
})

test('one place reads what the session keeps of the profile', () => {
  const having = (pattern: RegExp) =>
    [...sources].filter(([, text]) => pattern.test(text)).map(([file]) => file)
  expect(
    having(/\bprofile_(?:household|membership|proof_hash|until)\b/).toSorted(),
  ).toEqual(['platform/profile-session.ts', 'platform/server-env.ts'])
  expect(having(/\bkeptProfile\(/).toSorted()).toEqual([
    OWNERS,
    'platform/profile-session.ts',
  ])
  expect(source(OWNERS).match(/\bkeptProfile\(/g)).toHaveLength(1)
  // The login alone says nothing of the profile: only what names its hash, and
  // the TV's page, which asks if there is one.
  expect(having(/\.verifiedSession\(/).toSorted()).toEqual([
    OWNERS,
    'platform/service-pages.ts',
    'platform/tv-page.ts',
  ])
})

test('a Casa’s browser has its profile by the same resolver, and one page of its own', () => {
  const having = (pattern: RegExp) =>
    [...sources].filter(([, text]) => pattern.test(text)).map(([file]) => file)
  const BROWSERS = 'platform/shared-browsers.ts'
  expect(having(/\bcasaProfile\b/).toSorted()).toEqual([OWNERS, BROWSERS])
  // Only the login's own answer calls it (#3679).
  expect(source(OWNERS).match(/\boptions\.casa\b/g)).toHaveLength(1)
  expect(having(/\bprofileInCasa\(/)).toEqual([BROWSERS])
  // What runs apart from the profile open there: the Casa's page, which names
  // whom it is of, and what the browser itself sends.
  expect(having(/\basCasaBrowser\(/)).toEqual(['content/shared-household.ts'])
  expect(having(/\bfromCasaBrowser\(/).toSorted()).toEqual([
    'platform/households.ts',
    'platform/operations.ts',
    OWNERS,
  ])
})

test('what asks when a login ends reads the real expiry', () => {
  // Every statement on the logins, but the one that writes a new one.
  const statements = [...sources].flatMap(([file, text]) =>
    every(text, /((?:'[^'\n]*|`[^`]*)\bweb_sessions\b[^'`]*['`])/g)
      .filter(
        (sql) => !/INSERT INTO web_sessions|(?:CREATE|ALTER) TABLE/.test(sql),
      )
      .map((sql) => ({ file, sql })),
  )
  expect(statements.length).toBeGreaterThan(8)
  // `a`: the Trakt attempt's own.
  const bare = statements.filter(({ sql }) =>
    /(?<!a\.|excluded\.|, )\bexpires_at\s*(?:<|>|=(?! excluded))/.test(sql),
  )
  expect(bare).toEqual([])
})
