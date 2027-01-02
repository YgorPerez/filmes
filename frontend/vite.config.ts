import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, minifySync, type PluginOption } from 'vite-plus'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { STORE_ID } from '@filmes/extension/store'
import { localWorkers } from '../scripts/local-workers'
import { compactHevcWorker } from './scripts/hevc-worker'
import { routePreloads, routeDependencies } from './scripts/route-preloads'
import { hasSourceMaps, sourceMapFiles } from './scripts/source-maps'
import { thirdPartyNotices } from './scripts/third-party-notices'

// Vitest only needs React and the notices' virtual module (a test that
// loads the route tree imports `/creditos/bibliotecas`): Start and nitro
// build the server, which no Vitest test uses.
const appPlugins = (): PluginOption[] => [
  // The Tailwind classes (`styles.css`, `ui/ds/tokens.css`), before Start.
  tailwindcss(),
  // Import a route once, including its loader, pending UI and 404. Leaving
  // any of those eager can pull the entire screen into the route tree.
  tanstackStart({
    // Every client reference ships its server function ID. Keep 128 bits
    // of the build-time identifier in a single URL-safe path segment.
    serverFns: {
      generateFunctionId: ({ filename, functionName }) =>
        createHash('sha256')
          .update(JSON.stringify([filename, functionName]))
          .digest('base64url')
          .slice(0, 22),
    },
    router: {
      codeSplittingOptions: {
        defaultBehavior: [
          [
            'loader',
            'pendingComponent',
            'component',
            'notFoundComponent',
            'errorComponent',
          ],
        ],
      },
    },
  }),
  // `src/start.ts` is the server's alone; the browser's is how it reads.
  {
    name: 'no-start-in-the-browser',
    enforce: 'pre',
    applyToEnvironment: ({ name }) => name === 'client',
    load: {
      filter: { id: /\/src\/start\.ts$/ },
      handler: () =>
        `import { readFetch } from '#/ui/page-reads'
export const startInstance = { getOptions: () => ({ serverFns: { fetch: readFetch } }) }`,
    },
  },
  routePreloads(),
  // The notices page's data, and the build's check that each library the
  // player loads on demand has its notice and stays out of the normal
  // bundles (#2591).
  thirdPartyNotices(),
  // JASSUB loads both subtitle worker variants by URL. Vite copies these
  // modules as assets, bypassing JS minification. Compress and shorten local bindings,
  // including internal functions, but leave the worker entry points intact.
  {
    name: 'compact-subtitle-workers',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const asset of Object.values(bundle)) {
        if (
          asset.type !== 'asset' ||
          !/^assets\/jassub-worker-(?:modern-)?[\w-]+\.js$/.test(asset.fileName)
        )
          continue
        asset.source = minifySync(
          asset.fileName,
          Buffer.from(asset.source).toString(),
          { compress: true, mangle: { toplevel: false } },
        ).code
      }
    },
  },
  compactHevcWorker(),
  // The maps a Relatório de falha reads (#2929), never beside the files.
  sourceMapFiles(),
  nitro({
    // The plugin above takes these too.
    sourcemap: hasSourceMaps(),
    features: { websocket: true },
    // A day, as the Avatares: a country may change its flag.
    routeRules: {
      '/flags/**': { headers: { 'cache-control': 'public, max-age=86400' } },
    },
    plugins: ['./server/check-variables.ts', './server/process-exit.ts'],
    handlers: [
      { route: '/meu-gosto/audio', handler: './server/old-audio.ts' },
      { route: '/api/tv/ao-vivo', handler: './server/live.ts' },
      // The WebTorrent tracker of the pages that play one torrent (#2574).
      { route: '/api/tv/sinal', handler: './server/signal.ts' },
    ],
  }),
  viteReact(),
  // The statistics report mostly renders a fixed snapshot, and the pages of
  // text (the legal ones, in a file every page loads, the libraries' notices
  // and the guide of the TVs) never draw again. Their generated memo caches
  // cost more client code than the few interactive controls warrant.
  // Title reasons are a static list too. The browser opens the native details.
  // The operations dashboard, its reports and year-end cards render snapshots too.
  babel({
    presets: [reactCompilerPreset()],
    exclude: [
      /[/\\]node_modules[/\\]/,
      /[/\\]ui[/\\](?:stats(?:-(?:compare|group|years|rows))?|legal-page|privacy-policy|terms|third-party-notices|tv-guide-page|title-reasons|year-in-review-card|show-done|stale-sessions|operations(?:-(?:playback|speed))?|failure-report-screen|report-facts)\.tsx$/,
    ],
  }),
]

/** The dark room (`--color-logo-shade` of `ui/ds/tokens.css`, the manifest's
 * `theme_color`), for the browser bar's `theme-color` meta (#1994): a meta
 * takes no CSS variable, and the root's chunk cannot carry the tokens. */
const THEME_COLOR = /--color-logo-shade:\s*(#[0-9a-f]{6});/u.exec(
  readFileSync(new URL('src/ui/ds/tokens.css', import.meta.url), 'utf8'),
)?.[1]

/** The commit the build is of, with its time in UTC first so that a later
 * version sorts after: `20261222.153012-7ac8dd0a4`. A Relatório de falha
 * says it (#2924). */
function siteVersion() {
  const git = spawnSync(
    'git',
    [
      'log',
      '-1',
      '--date=format-local:%Y%m%d.%H%M%S',
      '--format=%cd-%h',
      '--abbrev=9',
    ],
    { encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } },
  )
  return git.status === 0 ? git.stdout.trim() : 'dev'
}

export default defineConfig({
  // A drawn picture's worker starts workers of its own (#3159).
  worker: { format: 'es' },
  define: {
    'import.meta.env.FINDER_THEME_COLOR': JSON.stringify(THEME_COLOR),
    'import.meta.env.FINDER_VERSION': JSON.stringify(siteVersion()),
    // The e2e offers the extension before the store has it.
    'import.meta.env.FINDER_EXTENSION': JSON.stringify(
      process.env.FINDER_EXTENSION ?? STORE_ID,
    ),
    'import.meta.env.FINDER_BUILD': JSON.stringify(Date.now().toString(36)),
  },
  environments: {
    client: {
      build: {
        modulePreload: {
          resolveDependencies: (_, files, { hostType }) =>
            routeDependencies(files, hostType),
        },
        rolldownOptions: {
          output: {
            // Each lazy page repeats its imported filenames. Shorten the most
            // frequent names, keeping the PWA's prefix and eight-character
            // content hash. The entry already loads the v group.
            chunkFileNames: ({ name }) => {
              if (/^(?:rolldown-runtime|react|vendor)$/.test(name))
                return 'assets/v-[hash].js'
              if (
                /^(?:shell|shared|explore|social|profiles|home|viewing|reads|film-labels|floating|sheet-dialog|finder-apk|film-list|filter-lists|catalog-picker|profile-controls|profile-menu-panel|household|household-page|session-link|session-votes|DialogRoot|to-tv|shelf-pages)$/.test(
                  name,
                )
              )
                return 'assets/c-[hash].js'
              return 'assets/[name]-[hash].js'
            },
            // Rolldown's codeSplitting replaces advancedChunks. Keep the Start
            // client entry with the app: it imports the router instance.
            codeSplitting: {
              includeDependenciesRecursively: false,
              minSize: 4096,
              groups: [
                // The Diário with its entry's sheet, and the comparison pages, share profile controls.
                {
                  name: 'people-pages',
                  test: /\/ui\/(?:(?:diary(?:-entry)?|watch-meta)\.tsx|diary-view\.ts)$|\/routes\/_owner\/(?:diario\/index|pessoas\/\$pessoa\/(?:index|comparar\/\$outra))\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                // The release calendar, named shelves, Para ver, the pages of a studio, a
                // country and a language (#3817) and the Parecidos past the first
                // ones (#3841) share the catalog grid.
                {
                  name: 'shelf-pages',
                  test: /\/ui\/(?:facet-(?:load|route|screen)|shelf-page|similar-list|cinemas|cinema-comparison|cinema-radius|cinema-seats|trip-origin|cinema-features|use-showtime-filters|showtime-filters)\.tsx?$|\/finder\/(?:release-list|similar-list)\.ts$|\/content\/facet-page\.ts$|\/routes\/(?:lancamentos|_owner\/(?:prateleiras\/\$nome|para-ver|cinemas))\.tsx\?|\/ui\/to-watch\.tsx$|\/finder\/to-watch\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // These thin routes share the same screen and client imports.
                {
                  name: 'stats-pages',
                  test: /\/routes\/.*(?:estatisticas|retrospectiva).*\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                // Você, Ajustes and Sobre o Finder both read the version and its news. Para ver opens from Você, and
                // what the two read of it stays here: with the list controls, Amigos would load it.
                {
                  name: 'you-pages',
                  test: /\/ui\/(?:about-page|you-landing|to-watch-row|updates)\.tsx$|\/ui\/to-watch-queries\.ts$|\/content\/to-watch(?:-link)?\.ts$|\/packages\/finder\/(?:release-notes|about-words|to-watch-words)\.ts$|\/routes\/_owner\/voce(?:_\.(?:ajustes|sobre))?\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                // What Filtros, O que assistir? and the title search share, and
                // Explorar and Amigos load without (#3420).
                {
                  name: 'filter-lists',
                  test: /\/packages\/finder\/(?:discovery|filter-(?:facets|layout)|long-list|typed-search)\.ts$|\/ui\/ds\/searching\.tsx$/,
                  minSize: 0,
                  priority: 7,
                },
                // Keep the small routes that open the same settings or
                // import screens together instead of repeating their imports.
                {
                  name: 'account-pages',
                  test: /\/ui\/(?:my-taste-page|link-weight-preview|connections|ratings|rating-strip)\.tsx$|\/ui\/gallery-rating-draft\.ts$|\/routes\/_owner\/meu-gosto\/(?:index|dados|conta|excluir-conta|como-escolhe|fila|notas)\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                {
                  name: 'transfer-pages',
                  test: /\/ui\/(?:imports|ds\/file-picker)\.tsx?$|\/routes\/_owner\/(?:meu-gosto|pessoas\/\$pessoa)\/(?:importar|levar|entregar)\.tsx\?|\/ui\/service-page\.tsx?$|\/routes\/servicos\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                // The session steps and the two title list routes each
                // repeat the same imports when split into tiny chunks.
                {
                  name: 'session-pages',
                  test: /\/ui\/session(?:s|-list)\.tsx$|\/routes\/_owner\/sessoes\/(?:nova|index|\$sessao\/(?:index|pedido|contar))\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                {
                  // Film and series pages share the same title UI and route
                  // shell. Compress their thin wrappers together.
                  name: 'title-pages',
                  test: /\/routes\/(?:filme\/\$id\/index|serie\/\$id)\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                // The page of a name reads the profiles, 325 kB: in the files of the title pages, every title
                // and every title's sheet loaded them too, as with the lists a title is in (#4914).
                {
                  name: 'name-pages',
                  test: /\/routes\/nome\/\$id\.tsx\?|\/ui\/name-(?:preview\.ts|screen\.tsx)$/,
                  minSize: 0,
                  priority: 7,
                },
                {
                  // Reprodução and Editar perfil (#2961) save through one form.
                  name: 'playback-settings',
                  test: /\/(?:routes\/_owner\/(?:reproducao|voce_\.perfil)\.tsx\?|ui\/(?:audio-profile-page|my-profile-page|preferences-form|settings-head|language-list|subtitle-appearance-fields|ds\/avatar-gallery)\.tsx$|finder\/avatars\.ts$)/,
                  minSize: 0,
                  priority: 7,
                },
                // Operações, the Falhas and their reports (#2927), with what only
                // they read: an admin's pages cost nobody else a byte.
                // The player now reads failures/words through the discovery
                // decoder. Grouping it here pulls admin pages into playback
                // and repeats their preload lists in the entry (#5533).
                {
                  name: 'operations-pages',
                  test: /\/routes\/_owner\/operacoes[^/]*\.tsx\?|\/ui\/(?:failure-report-screen|operations-(?:playback|keys|speed|addons|diagnostic))\.tsx$|\/content\/(?:operations-page|platform-keys)\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // The Termos de uso and the privacy policy (#2532, #2533) share their layout: one chunk, off every
                // other page, instead of a route chunk each and one for the layout.
                {
                  name: 'legal-pages',
                  test: /\/(?:routes\/(?:termos|privacidade)\.tsx\?|ui\/(?:legal-page|terms|privacy-policy)\.tsx$)/,
                  minSize: 0,
                  priority: 7,
                },
                // The sign-up step, the deletion page it links to (#2925) and the Google confirmation that page leads to (#3203).
                {
                  name: 'consent-pages',
                  test: /\/(?:routes\/(?:aceite\/(?:index|excluir-conta)|confirmar)\.tsx\?|ui\/(?:consent-step|google-wait)\.tsx$|content\/(?:consent|google-wait)\.ts$)/,
                  minSize: 0,
                  priority: 7,
                },
                {
                  // Keep the steps reached through a guest link together,
                  // with the preview of Como foi, which only they read.
                  name: 'guest-pages',
                  test: /\/ui\/quick-reaction-preview\.ts$|\/routes\/(?:participar(?:\/(?:index|votar|(?:importar|indicar|perguntas)\/index))?|importar\/\$pessoa\/index|como-foi\/\$sessao\/\$pessoa\/(?:gosto\/)?index)\.tsx\?/,
                  minSize: 0,
                  priority: 7,
                },
                {
                  // Public profile tabs reuse the same social views and imports.
                  name: 'profile-pages',
                  test: /\/routes\/u\/\$handle\/(?:index|seguindo|seguidores|(?:diario|historico|lista)\/\$id|viu\/\$film)\.tsx\?|\/ui\/(?:watches-page|history-watch-(?:page|text)|profile-diary)\.tsx$/,
                  minSize: 0,
                  priority: 7,
                },
                {
                  // Owner lists, public lists, the lists a title is in and watched films all use
                  // film-list. Keep their route wrappers with the UI to share imports.
                  name: 'film-list',
                  test: /\/(?:routes\/(?:filme\/\$id\/listas|serie\/\$id_\.listas|_owner\/listas\/(?:index|\$id)|u\/\$handle\/(?:lista\/\$id|viu\/\$film))\.tsx\?|ui\/film-list\.tsx$)/,
                  priority: 7,
                },
                {
                  // Keep TV controls and preset fields with the household routes that use them.
                  name: 'household',
                  test: /\/(?:routes\/_owner\/(?:tv|casas\/(?:index|nova|\$casa\/index))\.tsx\?|ui\/(?:household(?:-deepl|-opensubtitles|-service-status|-services)?|service-(?:site-link|status-line)|adjust|preset-fields-form)\.tsx$|ui\/approval-request\.ts$|finder\/approval\.tsx$)/,
                  priority: 7,
                },
                {
                  name: 'react',
                  test: /node_modules\/(react|react-dom|scheduler)\//,
                  priority: 30,
                },
                {
                  name: 'vendor',
                  test: /node_modules\/(?:tailwind-merge|@tanstack\/(?:react-router|router-core|start-client-core|history|react-store|store|react-query|query-core)|seroval|seroval-plugins|cookie-es|use-sync-external-store)\//,
                  tags: ['$initial'],
                  priority: 20,
                },
                { name: 'startup', tags: ['$initial'], priority: 10 },
                // These small server function references and the mark that follows one on a poster:
                // most screens read them, each a few lines.
                // Keep the title header and reasons here too. The Cartaz and title page read both,
                // and each extra file adds a reference to the entry for every route that uses it.
                {
                  name: 'reads',
                  test: /\/(?:evidence\/star-wording|content\/(?:cinemas|seat-checks|gallery|film-page|import-actions|poster-mark|own-sign-in|profile-reasons|profile-reads|sessions|session-link|household-collection|season-previews)|ui\/(?:gallery-stamp|profile-refused|title-reasons|reason-card|ds\/film-header)|finder\/(?:reason-images|cinema-schedules))\.tsx?$/,
                  minSize: 0,
                },
                // Both ask her face before a page opens (#3678).
                {
                  name: 'profile-door',
                  test: /\/routes\/voltar\.tsx\?|\/ui\/profile-picker\.tsx$|\/content\/own-profile-path\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // Both public account entry points use the same login UI and
                // router. Keep the profile shelves out of the login request.
                // The page of a Link da Casa (#3205) is one too, a few lines.
                {
                  name: 'sign-in',
                  test: /\/routes\/(?:entrar|entrar-na-casa|reivindicar)\.tsx\?|\/ui\/(?:household-invite|card-page)\.tsx$|\/finder\/household-link-flow\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // The sheet a title opens in, off the title page and its player: it shows the name before they come (#4698).
                {
                  name: 'title-sheet',
                  test: /\/ui\/(?:film-(?:sheet|view-skeleton)\.tsx|(?:keep-sheet|title-view)\.ts)$/,
                  minSize: 0,
                  priority: 7,
                },
                // Keep episode-marks with show-parts in shared. Its PART_MARK reads MARK_WORDS
                // at load time. A shared -> viewing -> profiles -> shared cycle breaks sign-in,
                // so what episode-marks reads stays out of play-labels, which goes with the player.
                // The title page, one file per part (#2974), and the player it
                // opens: each reads the other's pieces, so a screen that loads
                // one always loads both. Only the Temporadas read several queries at once. What the player's own
                // chunks read of it while a film opens (#3237) is here too: the icons, the bar's drag, the flag, the
                // source's card and Ver aqui (#3764, #3765, #3767). Each of them loads this file anyway, and so does
                // Reprodução, which reads the lists of languages and the paced save (#3937, #3944).
                {
                  name: 'viewing',
                  test: /\/ui\/(?:episode-(?:card|menu)|film-(?:fold-read|other-titles|videos|about|about-tab|actions|cast|crew|details|evidence|form|grid|head|more|own-part|prizes|rating|reasons|releases|sagas|screen|seasons|similar|social|tabs|trailer|view|watch)|title-link-card|share-button|(?:send|hand|use-hand)-to-tv|show-on-tv|reaction-line|trailer-player|title-(?:news|writeups)|outside-reviews|ficha-pictures|carousel-start|preview-section|review-(?:card|section)|country-grid|continue-in-app|show-controls|season-(?:list|previews|selectors)|watch-(?:providers|foot)|vlc-guidance|player-failure|failure-options|playback-terms|supplied-media)\.tsx$|\/ui\/(?:(?:tv-sends|cast-(?:device|sender)|browser-translator|episode-player|kept-choice|many-cards|season-(?:place|reading)|title-back|title-tabs|use-play-now|film-sections|film-releases-query|full-crew-query|other-titles-query|other-videos-query|outside-reviews-query|title-news-query|take-focus|page-client|similar-titles|failure-ways)\.ts|ds\/hint\.tsx)$|\/content\/(?:crawler|film-releases|full-crew|other-titles|other-videos|player-details|title-(?:news|writeups)|outside-reviews|name-covers)\.ts$|\/engine\/src\/(?:recommendation\/reason|evidence\/line-link)\.ts$|\/finder\/(?:web-player|kept-quality|(?:country|language)-flags|player-pick|quality-list|source-details|episode-ranges|play-labels|local-service|subtitles|season-window|prizes|preview-words|review-card|video-stills|crew-list|portrait|ficha|country-search|news-headlines|writeup-pages|outside-reviews|review-translation|use-(?:translation|episode-synopsis)|release-dates|sagas|full-crew|other-titles|other-videos|paired-download|playback-(?:recovery|trace|terms-copy)|converted-file|background-check|ask-first|picture-conversion|native-containers|source-race|language-search|browser-torrent|subtitle-(?:delay|fit)|file-reference|another-subtitle|heard-speech|local-reading|seek-thumbnails|speech-sync|supplied-media|stutter-watch|missed-preference|decoded-codecs|live)\.tsx?$|\/finder\/(?:language-flags|seals)\.json|\/@tanstack\/(?:react-query|query-core)\/.*\/(?:useQueries|queriesObserver)\.js$|\/ui\/(?:drawn-picture\/drawing|film-ahead|player-(?:frame|loading|panel-shape|whole)|page-place|paced-save)\.ts$|\/ui\/(?:next-episode-card|whole-player|source-card-face|ds\/(?:(?:country|language)-flag|person-portrait|star-row|studio-logo))\.tsx$|\/finder\/(?:cut-game|extension|link-test|play-watch)\.ts$|\/(?:finder|ui)\/(?:seek-drag|from-tv)\.ts$|\/icons\/dist\/react\/default\/(?:captions-on|pause|play|seek|speech|volume-(?:high|off))\.js$|\/@videojs\/utils\/dist\/(?:object\/deep-equal|predicate\/predicate)\.js$/,
                  priority: 7,
                },
                // The connection to the Casa's TVs and to a Chromecast (#3768, #4023, #4029), which a title's page and
                // the remote load after what is on the screen.
                {
                  name: 'to-tv',
                  test: /\/ui\/(?:browser-link|handing|sending|cast-(?:link|start))\.ts$|\/content\/cast\.ts$|\/finder\/(?:hand-to-tv|watch-on-tv|remote-(?:control|link))\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // The two pages about a TV that a phone or a computer opens: the guide (#4027) and the one the app
                // casts from (#4030). Off `legal-pages`, whose frame they use, since every page loads that one.
                {
                  name: 'tv-pages',
                  test: /\/routes\/(?:na-tv|_owner\/transmitir)\.tsx\?|\/ui\/(?:tv-guide-page|cast-page)\.tsx$|\/finder\/cast-address\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // The words about the page of a Casa and the guide of the TVs, each read by the same few screens.
                {
                  name: 'household-page',
                  test: /\/finder\/(?:household-page|tv-guide)\.ts$|\/households\/tv-kinds\.ts$|\/content\/household-share\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // The invite and the steps it shows (#2946): one file, that only
                // a phone not invited yet loads.
                {
                  name: 'app-invite',
                  test: /\/ui\/(?:app-invite|apple-install)\.tsx$/,
                  minSize: 0,
                  priority: 7,
                },
                // The APK's link is in the invite (`app-invite.tsx`), in Sobre o Finder
                // and in the player. It stays out of the other screens' chunks: from
                // there, it brought 1.2 MB of their code to the first page (#2864).
                // It takes along the `useQuery` it reads: in Início's (#3487), every screen would load it.
                {
                  name: 'finder-apk',
                  test: /\/ui\/finder-apk\.tsx$/,
                  minSize: 0,
                  priority: 7,
                  includeDependenciesRecursively: true,
                },
                // Widely used by editors and detail screens, but not by Home. How she
                // watches is here too: Você and Reprodução read it without the player.
                // It reads `shared`, so nothing Explore loads goes here: `shared` reads Explore,
                // and that loop breaks initialization. `watch-form`, the words that `watch-labels` spreads,
                // comes along: among the profiles, a film opened first read them before they existed.
                // So do the lists of languages, the grid of a name's titles, how a page counts them and what a title page's marks and tabs are:
                // from the title page's file, they brought all of it to the sheet (#4698).
                {
                  name: 'film-labels',
                  test: /\/(?:ui\/(?:film-(?:declared|loaders|marks)|(?:ficha|list|name)-words|watch-labels)|content\/name-grid|finder\/(?:settings|subtitle-appearance|kept-links|handoff|facet-page|name-page|watch-form|language-lists|title-page))\.ts$/,
                  priority: 7,
                },
                // What a title's page and its sheet read of the files that most screens share. In `shared`, these few
                // lines made every title load the Sessões, the profiles and Base UI's sheets with them, 290 kB (#4914).
                // So nothing here may import `shared`: `platform` brings what it reads of react-native-web.
                {
                  name: 'title-parts',
                  test: /\/(?:ui\/(?:source-text|title-queries|evidence-words|show-(?:done|form|progress)|share|buzz|session-(?:actions|button)|shadcn\/textarea|ds\/(?:use-broken-image|fold-row|modal|text-area|panel))|content\/(?:show-(?:action|done)|lists)|finder\/(?:watch-offers|screens|platform|show-parts|episode-marks|social-views|title-reasons))\.tsx?$|\/react-native-web\/dist\/(?:exports\/UIManager|modules\/(?:getBoundingClientRect|setValueForStyles|unitlessNumbers))\/\w+\.js$/,
                  minSize: 0,
                  priority: 7,
                },
                // The credits page, the libraries' notices it leads to and the frame they share, a few kilobytes in all.
                {
                  name: 'credits-pages',
                  test: /\/(?:routes\/creditos(?:_\.bibliotecas)?\.tsx\?|ui\/(?:credits-shell|third-party-notices)\.tsx$|content\/notices\.ts$)/,
                  minSize: 0,
                  priority: 7,
                },
                // "Relatar problema" (#2928): read only once she pressed the button.
                {
                  name: 'failure-reports',
                  test: /\/ui\/report-(?:problem|facts|values)\.tsx?$/,
                  minSize: 0,
                  priority: 7,
                },
                // What sends a Relatório de falha by itself. Every page that drew slow frames sends one, so it brings
                // no screen along: with "Relatar problema", it loaded 240 kB on the phones that were already slow,
                // under the finger of who was using them (#4693).
                // page-failures.e2e.ts blocks it by this name.
                {
                  name: 'failure-sender',
                  test: /\/finder\/(?:web-failure-report|error-facts)\.ts$/,
                  minSize: 0,
                  priority: 10,
                },
                // The open sheet and the open modal (#2870) are one popup on the
                // same Dialog, loaded at the first press of a button, with
                // what a card's sheet holds. shadcn's Sheet is under both. The question of the vote,
                // a few lines on that modal, is a file of its own: it reads the Sessões (#4693).
                {
                  name: 'sheet-dialog',
                  test: /\/ui\/(?:ds\/(?:sheet-dialog|modal-dialog|card-options)|shadcn\/sheet)\.tsx$/,
                  minSize: 0,
                  priority: 7,
                },
                // What an open sheet reads that whole screens read too. In `shared`, `reads` and `social`, it made the
                // first ⋯ of a card load those screens, 340 kB, before its sheet opened (#4693). So nothing here
                // may import them.
                {
                  name: 'sheet-parts',
                  test: /\/ui\/ds\/(?:star-scale|sheet-(?:header|behaviour))\.tsx?$/,
                  minSize: 0,
                  priority: 10,
                },
                // The form of a new Lista, in the sheet of Listas and in a card's: its fields come from the screens'
                // files, so the card's options load without it (#4693).
                {
                  name: 'new-list-form',
                  test: /\/ui\/ds\/(?:card-new-list|new-list-form)\.tsx$/,
                  minSize: 0,
                  priority: 7,
                },
                // What the player reads of a file's own tracks: it loads all of it.
                {
                  name: 'converted-stream',
                  test: /\/(?:converted-stream|mp4-fragments|embedded-(?:audio|file))\.ts$/,
                  minSize: 0,
                  priority: 7,
                },
                // What Base UI's sheets (the Dialog, in the Friends screen) and the
                // popovers, menus and comboboxes that load on demand (#2745) share:
                // a chunk of its own, so a first popover on Início never fetches
                // the Friends screen, and the Friends screen none of the popovers.
                // The data attributes are what those pieces read of the tooltip and the
                // collapsible: in another chunk, this one imports it back and breaks initialization.
                {
                  name: 'floating',
                  test: /\/node_modules\/(?:@floating-ui\/|@base-ui\/utils\/|@base-ui\/react\/(?:floating-ui-react|internals|utils|merge-props|use-render|field|fieldset|form|direction-provider|csp-provider|tooltip\/trigger\/TooltipTriggerDataAttributes|collapsible\/(?:panel|trigger)\/Collapsible\w+DataAttributes))/,
                  minShareCount: 2,
                  priority: 7,
                },
                {
                  name: 'catalog-picker',
                  test: /\/ui\/(?:catalog-combobox|ds\/film-cover)\.tsx$/,
                  priority: 7,
                },
                // Explore uses the same carousel as the streamed shelves.
                // A row must never fetch the entire Friends screen.
                {
                  name: 'embla',
                  test: /\/ui\/shadcn\/embla\.ts$/,
                  priority: 7,
                  includeDependenciesRecursively: true,
                },
                // What most screens share, in one chunk without a `maxSize`: cut in two, the
                // halves import each other, and one reads the other's words before they
                // exist, so no page opens (#2982). A page loads both anyway. A `minSize` can
                // strand a dependency in the same way.
                {
                  name: 'shared',
                  minShareCount: 25,
                  priority: 3,
                },
                // Give the authenticated shell and Home their own static
                // dependencies before grouping the rest by fan-out. `theme-of`, a few
                // lines, goes with the shell: next to the popovers that read it, it
                // brought all of Base UI's sheets to Amigos (#2944). So does `option`,
                // which Amigos and the stars of a card's sheet read, and `playback-outcome`,
                // which the player and what sends a failure do. With `typed-early` in `reads`, the
                // first popover loaded all of `shared` (#4693).
                {
                  name: 'shell',
                  test: /\/routes\/_owner\.tsx\?|\/ui\/ds\/(?:(?:theme-of|typed-early)\.ts|option\.tsx)$|\/finder\/playback-outcome\.ts$/,
                  priority: 9,
                  includeDependenciesRecursively: true,
                },
                {
                  // The card of the last Sessão is on almost every Início (#2944):
                  // in the same file, it costs no request of its own. Nor does the
                  // visitor's read, one line (#3034).
                  name: 'home',
                  test: /\/routes\/index\.tsx\?|\/ui\/last-session\.tsx$|\/content\/visitor-home\.ts$/,
                  priority: 8,
                  includeDependenciesRecursively: true,
                },
                {
                  // Friends and Explore share the list controls. Keep filters
                  // and forms here so Explore only adds its grid
                  // and the carousel, which the Histórico Feed no longer uses.
                  // The Casa's fields are built on the ones here, and
                  // `service-ids` names the services they toggle.
                  name: 'social',
                  test: /\/(?:routes\/_owner\/(?:amigos\/index|feed)\.tsx\?|ui\/(?:gallery-query\.ts|(?:list-filters|post-form|household-field)\.tsx|ds\/(?:chip|searching|sheet)\.tsx)$)|\/finder\/service-ids\.ts$/,
                  priority: 6,
                  includeDependenciesRecursively: true,
                },
                {
                  // With the Galeria's pages: every screen that reads them has
                  // Explorar's grid, and Amigos does without.
                  name: 'explore',
                  test: /\/routes\/explorar\.tsx\?|\/ui\/gallery-pages\.ts$/,
                  priority: 5,
                  includeDependenciesRecursively: true,
                },
                // Lists and moderation use the profile controls alone. The
                // profile routes and people UI already import each other.
                // Adicionar (#3200) opens from Amigos on a tap and has their
                // Seguir on its rows: here, Amigos does not load it to open.
                {
                  name: 'profile-controls',
                  test: /\/(?:ui\/(?:profile|find-people|friend-invite)\.tsx|ui\/share\.ts|content\/(?:follow|friend-invite)\.ts|finder\/friend-invite\.ts)$/,
                  priority: 2,
                },
                {
                  name: 'profiles',
                  priority: 1,
                  test: /\/routes\/.*(?:estatisticas|retrospectiva).*\.tsx\?|\/routes\/(?:_owner\/(?:amigos\/bloqueados|pessoas\/(?:index|\$pessoa\/(?:index|comparar\/\$outra)))|u\/\$handle\/(?:index|seguindo|seguidores))\.tsx\?/,
                  includeDependenciesRecursively: true,
                },
              ],
            },
          },
        },
      },
    },
  },
  resolve: { tsconfigPaths: true },
  // resvg's WebAssembly goes into the share image's chunk as an asset
  // (`?inline`, `platform/year-in-review-image.ts`, #628): Vite only takes
  // a `.wasm` as `?init` otherwise.
  assetsInclude: ['**/*.wasm'],
  plugins: process.env.VITEST
    ? [viteReact(), thirdPartyNotices()]
    : appPlugins(),
  test: {
    include: [
      'src/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
      'server/**/*.test.ts',
      'nginx/**/*.test.ts',
      'lint/**/*.test.ts',
    ],
    // The stories run in a Chrome (`vitest.stories.config.ts`).
    exclude: ['src/**/*.browser.test.tsx'],
    environment: 'node',
    maxWorkers: localWorkers(1),
    // The DOM tests (`@vitest-environment happy-dom`) run with reduced
    // motion, so a Voto counts at once; a test that wants the animation
    // stubs `matchMedia`.
    environmentOptions: {
      happyDOM: { settings: { device: { prefersReducedMotion: 'reduce' } } },
    },
    setupFiles: ['./vitest.setup.ts'],
    // The public addons' addresses, which the deploy writes from its secrets
    // (#2613): hosts that never resolve, so every test stubs the fetch.
    env: {
      // No UDP to the trackers (#2814).
      FILMES_SEED_SCRAPE: 'off',
      FILMES_TORRENTIO_URL: 'https://torrentio.test/',
      FILMES_BRAZUCA_URL: 'https://brazuca.test/',
      FILMES_MEDIAFUSION_PUBLIC_URL: 'https://mediafusion.test/public/',
    },
    // The manifest reads its colors from the tokens (`platform/pwa.ts`);
    // Vitest blanks every other stylesheet.
    css: { include: [/tokens\.css/u] },
    // The deploy tests run real ssh/rsync fakes and the engine tests read the
    // fixture; they pass 5 s when other sessions load this machine.
    testTimeout: 30_000,
    // The engine's fixture (English filmes-dados and config, the database
    // the engine builds), for the tests that run the real engine
    // (`useFixture`). Built once and cached, as in the engine's own tests.
    globalSetup: [
      '../scripts/end-with-runner.ts',
      '../packages/engine/test/global-setup.ts',
    ],
  },
})
