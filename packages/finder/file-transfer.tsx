import { reportImportFailure } from './app-failure-report'
import { fileResult, type TransferKind, type TransferStage } from './transfer'
import { button } from './file-button'
import { useState, useEffect } from 'react'
import { Text, View } from 'react-native'
import { FinderDevice } from './device'
import { label } from './access'
import { body } from './cinema'
import { Details, type Report as ZipReport } from './account-zip'
import {
  animeRefusal,
  ScoreScale,
  Mapping,
  Summary,
  type Report as ImportReport,
} from './import-screen'

const device: {
  call(action: string, json: string): Promise<string>
  pickImport(): Promise<string | null>
  clearImport(): void
  saveTransfer(
    person: string,
    format: string,
    operation: string,
  ): Promise<string>
} = FinderDevice

const actions: Record<TransferKind, string> = {
  import: 'Importar histórico e listas',
  imdb: 'Exportar Notas · CSV do IMDb',
  letterboxd: 'Exportar Diário · CSV do Letterboxd',
  'letterboxd-watchlist': 'Exportar Watchlist · CSV do Letterboxd',
  zip: 'Salvar backup completo em ZIP',
  restore: 'Restaurar Conta de um ZIP',
}
const messages: Record<string, string> = {
  listening: 'Aguardando a TV. Escolha este celular na TV e atualize aqui.',
  select: 'Escolha o arquivo no aparelho indicado. Até 20 MB.',
  reading: 'Conferindo o arquivo…',
  scale: 'Escolha a escala das notas na TV.',
  map: 'Confira as colunas na TV.',
  preview: 'Confira a prévia na TV. Nada foi salvo.',
  applying: 'Salvando na Conta…',
  confirm:
    'Confirme na TV antes de escolher a pasta. Quem acessa a pasta pode ler os dados privados.',
  save: 'Escolha uma pasta segura no aparelho indicado.',
  saving: 'Salvando o arquivo…',
  done: 'Transferência concluída.',
  cancelled: 'Transferência cancelada.',
  failed:
    'Não foi possível concluir. Confira o histórico ou a pasta antes de tentar novamente.',
}
type State = {
  stage: TransferStage
  phones?: { id: string; name: string }[]
  local?: boolean
  kind: TransferKind
  operation: string
  destination: string
  source: string
  original?: string
  refusal?: string
  columns?: string[]
  report?: ZipReport | ImportReport
}
type Props = {
  person: string
  television: boolean
  picker: (open: boolean) => void
}
export function FileTransfer({ person, television, picker }: Props) {
  const [view, show] = useState<State>()
  const [destination, choose] = useState('')
  const [busy, status] = useState('')
  const [error, warn] = useState('')
  const [path, location] = useState('')
  const [receipt, remember] = useState<{ operation: string; saved: boolean }>()
  const stage = view?.stage
  const operation = view?.operation
  const local = television && view?.local
  const moving = !television || local
  const done = stage === 'done'
  const waiting =
    stage &&
    (['listening', 'reading', 'applying', 'saving'].includes(stage) ||
      (!moving && ['select', 'save'].includes(stage)) ||
      (!television && ['preview', 'scale', 'map', 'confirm'].includes(stage)))
  useEffect(() => {
    if (!view || !waiting || busy || error) return
    let active = true
    const timer = setTimeout(() => {
      device
        .call(
          'administrar',
          JSON.stringify({ action: 'files', person, step: 'status' }),
        )
        .then((json) => {
          if (active) show(JSON.parse(json) as State)
        })
        .catch(() => {
          if (active)
            warn('Conexão interrompida. Atualize para consultar o resultado.')
        })
    }, 3000)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [waiting, busy, error, person, view])
  async function send(step: string, fields: object = {}) {
    const json = await device.call(
      'administrar',
      JSON.stringify({ action: 'files', step, person, operation, ...fields }),
    )
    return JSON.parse(json) as State
  }
  async function refresh() {
    const result = await send('status')
    if (result.stage === 'saving' && receipt?.operation === result.operation)
      return send('finish', receipt)
    return result
  }
  async function pick() {
    picker(true)
    const file = await device.pickImport()
    if (!file) return await send('cancel')
    status('Enviando e conferindo o arquivo…')
    return await send('upload', JSON.parse(file) as object)
  }
  async function save(state: State) {
    picker(true)
    const { status: outcome, path } = fileResult(
      await device.saveTransfer(person, state.kind, state.operation),
    )
    if (outcome === 'cancelled') return await send('cancel')
    if (outcome === 'unavailable')
      throw Object.assign(new Error(), { code: 'picker' })
    const saved = outcome === 'saved'
    if (saved) location(path)
    const resultState = { operation: state.operation, saved }
    remember(resultState)
    const current = await send('status')
    return current.stage === 'saving' ? send('finish', resultState) : current
  }
  async function run(message: string, work: () => Promise<State>) {
    if (busy) return
    status(message)
    warn('')
    try {
      const next = await work()
      show(next)
      if (next.stage === 'idle') choose('')
    } catch (e) {
      const refusal = reportImportFailure(e)
      warn(
        refusal
          ? 'Seletor indisponível ou arquivo inválido. Atualize para tentar de novo ou cancelar e usar outro aparelho.'
          : 'Sem confirmação. Atualize para consultar o resultado. Se o acesso expirou, confirme a mesma Conta nos dois aparelhos.',
      )
    }
    if (stage === 'select' && moving) device.clearImport()
    picker(false)
    status('')
  }
  function command(title: string, step: string, fields: object = {}) {
    return button(
      title,
      () =>
        void run(step === 'confirm' ? 'Confirmando…' : 'Consultando…', () =>
          send(step, fields),
        ),
    )
  }
  const retry = button(
    'Atualizar situação',
    () => void run('Consultando…', refresh),
  )
  if (!view && !busy && !error)
    return button(
      television
        ? 'Importar, exportar ou restaurar arquivos'
        : 'Transferir arquivos com a TV',
      () => void run('Consultando…', refresh),
    )
  const terminal = done || stage === 'cancelled' || stage === 'failed'
  return (
    <View className="gap-2.5">
      <Text className={label}>Arquivos de @{person} · Conta confirmada</Text>
      {view?.operation && (
        <Text className={body}>
          {actions[view.kind]} ·{' '}
          {local ? 'Nesta TV' : view.source + ' ↔ ' + view.destination}
          {view.original ? ' · ' + view.original : ''}
        </Text>
      )}
      <Text accessibilityLiveRegion="polite" className={body}>
        {busy ||
          error ||
          animeRefusal(view?.refusal) ||
          (stage && messages[stage])}
      </Text>
      {!!path && <Text className={body}>Arquivo salvo em {path}</Text>}
      {!busy &&
        (error ? (
          retry
        ) : (
          <>
            {stage === 'idle' &&
              (television ? (
                <>
                  {!destination ? (
                    <>
                      {button('Usar arquivos desta TV', () => choose('local'))}
                      <Text className={body}>
                        {view?.phones?.length
                          ? 'Escolha um celular pareado.'
                          : 'Nenhum celular disponível. No celular pareado com esta Casa, confirme a Conta de @' +
                            person +
                            ' e abra “Transferir arquivos com a TV”.'}
                      </Text>
                      {view?.phones?.map(({ id, name }) =>
                        button(name, () => choose(id)),
                      )}
                      {retry}
                    </>
                  ) : (
                    <>
                      <Text className={body}>
                        {destination === 'local'
                          ? 'Nesta TV'
                          : view?.phones?.find(
                              (phone) => phone.id === destination,
                            )?.name}
                      </Text>
                      {Object.entries(actions).map(([kind, title]) =>
                        command(title, 'begin', { kind, destination }),
                      )}
                      {button('Mudar aparelho', () => choose(''))}
                    </>
                  )}
                </>
              ) : (
                command('Disponibilizar este celular para a TV', 'listen')
              ))}
            {stage === 'select' &&
              moving &&
              button(
                'Escolher arquivo',
                () => void run('Escolhendo arquivo…', pick),
              )}
            {stage === 'save' &&
              moving &&
              view &&
              button(
                'Escolher pasta e salvar',
                () =>
                  void run('Aguardando destino e salvando…', () => save(view)),
              )}
            {stage === 'scale' && television && (
              <ScoreScale
                preview={(scale) =>
                  void run('Conferindo…', () => send('scale', { scale }))
                }
              />
            )}
            {stage === 'map' && view?.columns && (
              <Mapping
                columns={view.columns}
                preview={(mapping) =>
                  void run('Conferindo…', () => send('map', { mapping }))
                }
              />
            )}
            {view?.report &&
              ('from' in view.report ? (
                <Details report={view.report} done={done} />
              ) : (
                <Summary report={view.report} />
              ))}
            {television &&
              (stage === 'preview' || stage === 'confirm') &&
              command(
                stage === 'confirm'
                  ? 'Confirmar exportação'
                  : view?.kind === 'restore'
                    ? 'Confirmar restauração'
                    : 'Confirmar importação',
                'confirm',
              )}
            {stage !== 'idle' && !terminal && retry}
            {stage &&
              ['select', 'save', 'scale', 'map', 'preview', 'confirm'].includes(
                stage,
              ) &&
              command('Cancelar transferência', 'cancel')}
            {(terminal || stage === 'listening') &&
              button(
                terminal ? 'Nova transferência' : 'Parar de aguardar',
                () => {
                  location('')
                  void run('Consultando…', () => send('reset'))
                },
              )}
            {stage === 'idle' &&
              button('Fechar arquivos', () => {
                show(undefined)
                choose('')
              })}
          </>
        ))}
    </View>
  )
}
