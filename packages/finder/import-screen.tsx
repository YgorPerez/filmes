import { button as action } from './file-button'
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { reportImportFailure } from './app-failure-report'
import { scoreScales } from './transfer'
import { FinderDevice } from './device'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { SearchField } from './search-field'
import { SERVICES_WORDS } from './service-connections'

type FileInput = {
  original: string
  selection: string
  scale?: string
  mapping?: Record<string, string>
}
type Item = { id: string; name: string; year: number | null }
type Film = { id: string; title: string; year: number | null }
export type Report = {
  source: string
  manga?: number
  adult?: number
  rewatches?: number
  rewatching?: number
  facts?: number
  notice?: string
  ratings?: number
  seen?: number
  changed?: number
  unresolvedShows?: number
  unresolvedEpisodes?: number
  matched?: number
  unmatched?: string[]
  outside?: number
  series?: number
  episodes?: number
  shows?: number
  watchlist?: number
  queue?: Item[]
}
type Step =
  | { kind: 'start' }
  | { kind: 'scale'; file: FileInput }
  | { kind: 'map'; file: FileInput; columns: string[] }
  | { kind: 'preview'; file: FileInput; report: Report }
  | { kind: 'done'; report: Report }
  | { kind: 'queue'; queue: Item[] }
  | { kind: 'search'; item: Item; films: Film[] }

const sources: Record<string, string> = {
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  imdb: 'IMDb',
  simkl: 'Simkl',
  myanimelist: 'MyAnimeList',
  kitsu: 'Kitsu',
  anilist: 'AniList',
  tvtime: 'TV Time',
  netflix: 'Netflix',
  csv: 'CSV',
}
const itemName = (item: Item) =>
  item.name + (item.year ? ' (' + item.year + ')' : '')
export function Mapping({
  columns,
  preview,
}: {
  columns: string[]
  preview: (fields: Record<string, string>) => void
}) {
  const [fields, set] = useState<Record<string, string>>({
    tipo: 'vistos',
    escala: '10',
  })
  const choices = (
    name: string,
    title: string,
    options: Record<string, string>,
  ) => (
    <View key={name} className="gap-2">
      <Text className={label}>{title}</Text>
      <View className="flex-row flex-wrap gap-2">
        {Object.entries(options).map(([value, text]) => (
          <Choice
            key={value}
            selected={(fields[name] ?? '') === value}
            onPress={() => set({ ...fields, [name]: value })}
          >
            <Text className={body}>{text}</Text>
          </Choice>
        ))}
      </View>
    </View>
  )
  const options = Object.fromEntries([
    ['', 'Nenhuma'],
    ...columns.map((column) => [column, column]),
  ])
  return (
    <>
      <Text className={body}>
        Escolha as colunas do CSV. Informe pelo menos o título ou o código do
        IMDb.
      </Text>
      {choices('tipo', 'Conteúdo', {
        vistos: 'Já vi',
        notas: 'Notas',
        lista: 'Quero ver',
      })}
      {choices('col-titulo', 'Título', options)}
      {choices('col-imdb', 'Código do IMDb', options)}
      {choices('col-ano', 'Ano', options)}
      {choices('col-data', 'Data', options)}
      {choices('col-nota', 'Nota', options)}
      {fields['col-nota'] &&
        choices('escala', 'Nota máxima', {
          '5': '5',
          '10': '10',
          '100': '100',
        })}
      {action('Ver prévia', () => preview(fields))}
    </>
  )
}

const reasons: Readonly<Record<string, string>> = {
  anime_json: 'O JSON não é uma lista válida do AniList.',
  anime_xml: 'O XML não é uma lista válida do MyAnimeList ou do Kitsu.',
  anime_gzip: 'O arquivo gzip está danificado.',
  anime_large:
    'A lista excede o limite de 20 MB, 20 mil títulos ou 100 mil episódios.',
  anime_entities:
    'O XML contém declarações de entidades ou de tipo de documento.',
  anime_empty: 'A lista está vazia.',
  anime_manga:
    'Este arquivo é a lista de mangás. Exporte a lista de anime e envie esse arquivo.',
}
export const animeRefusal = (code: unknown) =>
  typeof code === 'string' && Object.hasOwn(reasons, code)
    ? reasons[code]
    : undefined

export function ScoreScale({ preview }: { preview: (scale: string) => void }) {
  return (
    <>
      <Text className={label}>
        Qual era a escala das suas notas no AniList?
      </Text>
      {scoreScales.map((scale) =>
        action(scale + ' pontos', () => preview(scale)),
      )}
    </>
  )
}

export function Summary({ report: r }: { report: Report }) {
  if (r.manga !== undefined)
    return (
      <>
        <Text className={label}>
          {sources[r.source]} · Títulos identificados: {r.matched} · Novos
          episódios: {r.episodes}
        </Text>
        <Text className={body}>
          Reprises: {r.rewatches} · Revendo: {r.rewatching} · Sem
          correspondência total ou parcial: {r.outside}
        </Text>
        <Text className={body}>
          Mangás ignorados: {r.manga} · Títulos adultos ignorados: {r.adult}
        </Text>
        <Text className={body}>
          Suas Notas do Finder ficam como estão. Um episódio já visto no Finder
          continua visto, mesmo que o arquivo tenha menos.
          {r.source === 'myanimelist' &&
            ' Se você conectou o MyAnimeList, o próximo envio sobe o progresso de lá de novo e manda de novo a nota que você deu aqui.'}
          {r.source === 'kitsu' &&
            ' O Kitsu só exporta títulos com código do MyAnimeList.'}
        </Text>
      </>
    )
  return (
    <>
      <Text className={label}>
        {sources[r.source]} ·{' '}
        {r.notice === 'repetido'
          ? 'Arquivo já importado'
          : 'Saldo de registros: ' + r.facts}
      </Text>
      <Text className={body}>
        {r.matched !== undefined
          ? 'Filmes identificados: ' + r.matched + ' · '
          : ''}
        Novas Notas: {r.ratings ?? 0} · Já vi: {r.seen ?? 0} · Notas alteradas:{' '}
        {r.changed ?? 0} · Quero ver: {r.watchlist ?? 0}
      </Text>
      <Text className={body}>
        Registros de séries: {r.shows ?? 0} · Novos episódios: {r.episodes ?? 0}{' '}
        · Filmes fora do catálogo: {r.outside ?? 0} · Episódios ignorados:{' '}
        {r.series ?? 0}
      </Text>
      {r.unresolvedShows !== undefined && (
        <Text className={body}>
          Séries sem correspondência: {r.unresolvedShows} · Episódios sem
          correspondência: {r.unresolvedEpisodes}
        </Text>
      )}
      {!!r.adult && (
        <Text className={body}>Títulos adultos ignorados: {r.adult}</Text>
      )}
      {r.unmatched?.length ? (
        <Text className={body}>
          Fora do catálogo: {r.unmatched.slice(0, 10).join(', ')}
        </Text>
      ) : null}
      <Text className={label}>Títulos a resolver: {r.queue?.length ?? 0}</Text>
      {r.queue?.slice(0, 10).map((item) => (
        <Text key={item.id} className={body}>
          {itemName(item)}
        </Text>
      ))}
    </>
  )
}

const MAL = 'MyAnimeList'
const FILE_STEP = SERVICES_WORDS.file.step

/** The step's one main action; the TV's focus lands on it. */
function mainAction(title: string, press: () => void) {
  return (
    <Choice primary preferred onPress={press}>
      <Text className={primaryLabel}>{title}</Text>
    </Choice>
  )
}

export function ImportScreen({
  name,
  send,
  back,
  history,
  web,
  openMyAnimeList,
  television = Platform.isTV,
  from = television ? 'Ajustes' : 'Sua Conta',
}: {
  name: string
  /** The page that opened it. */
  from?: string
  send: (input: Record<string, unknown>) => Promise<unknown>
  back: () => void
  history: () => void
  web: () => void
  /** She came for the file of MyAnimeList, and is asked for it alone (#5146). */
  openMyAnimeList?: (() => void) | undefined
  television?: boolean
}) {
  useEffect(
    () => () => {
      FinderDevice.clearImport?.()
    },
    [],
  )
  const [step, set] = useState<Step>({ kind: 'start' })
  const [busy, status] = useState('')
  const [error, warn] = useState('')
  const [query, type] = useState('')
  async function run(
    message: string,
    work: () => Promise<void>,
    failure?: string,
  ) {
    if (busy) return
    status(message)
    warn('')
    try {
      await work()
    } catch (e) {
      const refusal = reportImportFailure(e)
      const code =
        refusal && refusal !== 'picker'
          ? 'file'
          : e instanceof Object && 'code' in e
            ? e.code
            : null
      warn(
        animeRefusal(e instanceof Error ? e.message : null) ??
          (code === 'picker'
            ? 'Este aparelho não abriu o seletor. Tente de novo ou use o site.'
            : code === 'file'
              ? 'Não foi possível ler o arquivo. Escolha um arquivo de até 20 MB.'
              : code === 'offline' || code === 'timeout'
                ? 'Conexão interrompida. Confira o histórico antes de tentar novamente.'
                : (failure ??
                  'Confira o arquivo, as colunas e o acesso ao perfil e tente novamente.')),
      )
    }
    status('')
  }
  async function preview(file: FileInput) {
    status('Conferindo os títulos…')
    const report = (await send({ ...file, action: 'preview' })) as
      | Report
      | { columns: string[] }
      | { needsScale: true }
    if ('needsScale' in report) {
      set({ kind: 'scale', file })
      return
    }
    set(
      'columns' in report
        ? { kind: 'map', file, columns: report.columns }
        : { kind: 'preview', file, report },
    )
  }
  function pick() {
    void run('Escolhendo arquivo…', async () => {
      const selected: string | null = await FinderDevice.pickImport()
      if (selected) await preview(JSON.parse(selected) as FileInput)
    })
  }
  function queue() {
    void run('Lendo títulos…', async () =>
      set({
        kind: 'queue',
        ...((await send({ action: 'queue' })) as { queue: Item[] }),
      }),
    )
  }
  function search(item: Item, text: string) {
    type(text)
    void run(
      'Buscando no catálogo…',
      async () => {
        const { films } = (await send({
          action: 'search',
          id: item.id,
          query: text,
        })) as { films: Film[] }
        set({ kind: 'search', item, films })
      },
      'Não foi possível buscar o título. Tente novamente ou consulte a fila no site.',
    )
  }
  function reset() {
    FinderDevice.clearImport?.()
    warn('')
    set({ kind: 'start' })
  }
  if (busy)
    return (
      <Text accessibilityLiveRegion="polite" className={label}>
        {busy}
      </Text>
    )
  return (
    <>
      {step.kind === 'start' && (
        <BackLink preferred={false} label={from} onPress={back} />
      )}
      <PageTitle>Importar para {name}</PageTitle>
      {error ? (
        <Text accessibilityRole="alert" className={body}>
          {error}
        </Text>
      ) : null}
      {error &&
        (step.kind === 'queue' || step.kind === 'search') &&
        action('Abrir o site', web)}
      {step.kind === 'start' && openMyAnimeList && (
        <>
          {FILE_STEP.steps(MAL).map((line, index) => (
            <Text key={line} className={body}>
              {`${index + 1}. ${line}`}
            </Text>
          ))}
          {mainAction(FILE_STEP.pick, pick)}
          {action(FILE_STEP.open(MAL), openMyAnimeList)}
        </>
      )}
      {step.kind === 'start' && !openMyAnimeList && (
        <>
          <Text className={body}>
            Letterboxd, Trakt, IMDb, Simkl, TV Time, Netflix, AniList (JSON),
            MyAnimeList e Kitsu (XML ou XML.gz) ou outro CSV. Até 20 MB. Você
            confere a prévia antes de salvar.
          </Text>
          {/* A TV has no file picker (#2884): there the site takes the file. */}
          {television
            ? mainAction('Importar pelo site', web)
            : mainAction('Escolher arquivo', pick)}
          {action('Resolver títulos pendentes', queue)}
          {!television && action('Importar pelo site', web)}
        </>
      )}
      {step.kind === 'scale' && (
        <ScoreScale
          preview={(scale) =>
            void run('Conferindo…', () => preview({ ...step.file, scale }))
          }
        />
      )}
      {step.kind === 'map' && (
        <Mapping
          columns={step.columns}
          preview={(mapping) =>
            void run('Lendo CSV…', () => preview({ ...step.file, mapping }))
          }
        />
      )}
      {step.kind === 'preview' && (
        <>
          <Text className={body}>
            Prévia de{' '}
            {step.report.manga !== undefined
              ? 'lista de anime'
              : step.file.original}{' '}
            · Nada foi salvo.
          </Text>
          <Summary report={step.report} />
          {mainAction(
            'Confirmar importação',
            () =>
              void run('Importando para ' + name + '…', async () => {
                const report = (await send({
                  ...step.file,
                  action: 'apply',
                })) as Report
                set({ kind: 'done', report })
              }),
          )}
        </>
      )}
      {step.kind === 'done' && (
        <>
          <SectionTitle>Importação concluída</SectionTitle>
          <Summary report={step.report} />
          {openMyAnimeList && (
            <>
              <Text className={body}>
                {step.report.source === 'myanimelist'
                  ? FILE_STEP.done(MAL)
                  : FILE_STEP.other(MAL, sources[step.report.source]!)}
              </Text>
              {mainAction(FILE_STEP.back, back)}
            </>
          )}
          {!(openMyAnimeList && step.report.source === 'myanimelist') &&
            action('Resolver títulos pendentes', queue)}
        </>
      )}
      {step.kind === 'queue' && (
        <>
          <Text className={body}>
            {step.queue.length
              ? 'Escolha um título para procurar no catálogo.'
              : 'Nenhum título pendente.'}
          </Text>
          {step.queue.map((item, index) => (
            <ListRow
              key={item.id}
              preferred={index === 0}
              title={itemName(item)}
              onPress={() => search(item, item.name)}
            />
          ))}
        </>
      )}
      {step.kind === 'search' && (
        <>
          <Text className={body}>
            Qual filme corresponde a {itemName(step.item)}?
          </Text>
          <View className="flex-row items-center gap-3">
            <View className="flex-1">
              <SearchField
                television={television}
                field={{
                  label: 'Título ou código do IMDb',
                  placeholder: 'Título ou código do IMDb',
                  value: query,
                  change: type,
                  search: (text = query) => search(step.item, text),
                }}
              />
            </View>
            {action('Buscar', () => search(step.item, query))}
          </View>
          {!step.films.length && (
            <Text className={body}>
              Nenhum filme encontrado. Tente outro título ou o código do IMDb.
            </Text>
          )}
          {step.films.map((film) => (
            <View key={film.id}>
              {action(
                'Confirmar ' + film.title + ' (' + (film.year ?? film.id) + ')',
                () =>
                  void run(
                    'Atualizando histórico…',
                    async () => {
                      const result = (await send({
                        action: 'resolve',
                        id: step.item.id,
                        film: film.id,
                      })) as { queue: Item[] }
                      set({ kind: 'queue', queue: result.queue })
                    },
                    'Não foi possível confirmar este filme pelo app. Volte à fila ou tente confirmar pelo site.',
                  ),
              )}
            </View>
          ))}
          {action('Voltar à fila', queue)}
        </>
      )}
      {(step.kind === 'done' || step.kind === 'queue' || error !== '') &&
        action('Ver histórico', history)}
      {step.kind !== 'start' &&
        action(
          step.kind === 'preview' || step.kind === 'map'
            ? 'Cancelar'
            : 'Voltar ao início',
          reset,
        )}
    </>
  )
}
