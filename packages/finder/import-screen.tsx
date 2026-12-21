import { useEffect, useState } from 'react'
import { NativeModules, Text, TextInput, View } from 'react-native'
import { Choice, label } from './access'
import { body, heading } from './cinema'

type FileInput = {
  original: string
  selection: string
  mapping?: Record<string, string>
}
type Item = { id: string; name: string; year: number | null }
type Film = { id: string; title: string; year: number | null }
export type Report = {
  source: string
  facts: number
  notice: string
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
  tvtime: 'TV Time',
  netflix: 'Netflix',
  csv: 'CSV',
}
const itemName = (item: Item) =>
  item.name + (item.year ? ' (' + item.year + ')' : '')
function action(text: string, press: () => void) {
  return (
    <Choice onPress={press}>
      <Text className={label}>{text}</Text>
    </Choice>
  )
}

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
    <View key={name} style={{ gap: 8 }}>
      <Text className={label}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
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

export function Summary({ report: r }: { report: Report }) {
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

export function ImportScreen({
  name,
  send,
  back,
  history,
  web,
}: {
  name: string
  send: (input: Record<string, unknown>) => Promise<unknown>
  back: () => void
  history: () => void
  web: () => void
}) {
  useEffect(
    () => () => {
      NativeModules.FinderDevice.clearImport?.()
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
      const code = e instanceof Object && 'code' in e ? e.code : null
      warn(
        code === 'picker'
          ? 'Este aparelho não abriu o seletor. Tente de novo ou use o site.'
          : code === 'file'
            ? 'Não foi possível ler o arquivo. Escolha um arquivo de até 20 MB.'
            : code === 'offline' || code === 'timeout'
              ? 'Conexão interrompida. Confira o histórico antes de tentar novamente.'
              : (failure ??
                'Confira o arquivo, as colunas e o acesso ao perfil e tente novamente.'),
      )
    }
    status('')
  }
  async function preview(file: FileInput) {
    status('Conferindo os títulos…')
    const report = (await send({ ...file, action: 'preview' })) as
      | Report
      | { columns: string[] }
    set(
      'columns' in report
        ? { kind: 'map', file, columns: report.columns }
        : { kind: 'preview', file, report },
    )
  }
  function pick() {
    void run('Escolhendo arquivo…', async () => {
      const selected: string | null =
        await NativeModules.FinderDevice.pickImport()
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
    NativeModules.FinderDevice.clearImport?.()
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
      <Text className={heading} accessibilityRole="header">
        Importar para {name}
      </Text>
      {error ? (
        <Text accessibilityRole="alert" className={body}>
          {error}
        </Text>
      ) : null}
      {error &&
        (step.kind === 'queue' || step.kind === 'search') &&
        action('Abrir o site', web)}
      {step.kind === 'start' && (
        <>
          <Text className={body}>
            Letterboxd, Trakt, IMDb, Simkl, TV Time, Netflix ou outro CSV. Até
            20 MB. Você confere a prévia antes de salvar.
          </Text>
          {action('Escolher arquivo', pick)}
          {action('Resolver títulos pendentes', queue)}
          {action('Importar pelo site', web)}
        </>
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
            Prévia de {step.file.original} · Nada foi salvo.
          </Text>
          <Summary report={step.report} />
          {action(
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
          <Text className={heading}>Importação concluída</Text>
          <Summary report={step.report} />
          {action('Resolver títulos pendentes', queue)}
        </>
      )}
      {step.kind === 'queue' && (
        <>
          <Text className={body}>
            {step.queue.length
              ? 'Escolha um título para procurar no catálogo.'
              : 'Nenhum título pendente.'}
          </Text>
          {step.queue.map((item) => (
            <View key={item.id}>
              {action(itemName(item), () => search(item, item.name))}
            </View>
          ))}
        </>
      )}
      {step.kind === 'search' && (
        <>
          <Text className={body}>
            Qual filme corresponde a {itemName(step.item)}?
          </Text>
          <TextInput
            accessibilityLabel="Título ou código do IMDb"
            className={label}
            value={query}
            onChangeText={type}
          />
          {action('Buscar', () => search(step.item, query))}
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
      {step.kind === 'start'
        ? action('Voltar', back)
        : action(
            step.kind === 'preview' || step.kind === 'map'
              ? 'Cancelar'
              : 'Voltar ao início',
            reset,
          )}
    </>
  )
}
