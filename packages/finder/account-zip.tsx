import { fileResult } from './transfer'
import { button } from './file-button'
import { useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { FinderDevice } from './device'
import { label } from './access'
import { body } from './cinema'
import { HiddenCode } from './qr-first'
import { toast } from './toast'

const device: {
  accountZip(json: string, paired: boolean): Promise<string>
  pickImport(): Promise<string | null>
} = FinderDevice

const labels = {
  vetoes: 'Vetos',
  links: 'Ajustes',
  stated: 'Preferências',
  seen: 'Já vistos e Notas',
  groupPicks: 'Escolhas em grupo',
  watchlist: 'Lista do Finder',
  imports: 'Importações',
  programs: 'Programas',
  episodes: 'Episódios',
  favorites: 'Favoritos',
}
type Counts = Record<keyof typeof labels, number>
export type Report = {
  from: string
  sameAccount: boolean
  added: Counts
  kept: Counts
  ignored: Record<string, number>
}
type Preview = { token: string; report: Report }
type Operation = 'backup' | 'preview'
type Step =
  | { kind: 'ready' }
  | {
      kind: 'identity'
      operation: Operation
      challenge?: { code: string; url: string }
    }
  | { kind: 'preview'; preview: Preview }
  | { kind: 'done'; report: Report }

function summary(counts: Counts) {
  return (
    (Object.keys(labels) as (keyof Counts)[])
      .filter((k) => counts[k])
      .map((k) => labels[k] + ' (' + counts[k] + ')')
      .join(' · ') || 'nenhum registro'
  )
}
export function Details({ report, done }: { report: Report; done: boolean }) {
  return (
    <View className="gap-2">
      <Text className={label}>
        {done ? 'Restauração concluída' : 'Prévia do ZIP de @' + report.from}
      </Text>
      {!report.sameAccount && (
        <Text className={body}>Este arquivo veio de outra Conta.</Text>
      )}
      <Text className={body}>
        {done ? 'Adicionados' : 'A acrescentar'} — {summary(report.added)}
      </Text>
      <Text className={body}>
        Mantidos sem alteração — {summary(report.kept)}
      </Text>
      <Text className={body}>
        Ficam de fora (
        {Object.values(report.ignored).reduce((a, b) => a + b, 0)}) — Sessões,
        outras Pessoas, Listas, dados sociais, Casas e aparelhos.
      </Text>
    </View>
  )
}

function outcome(value: string) {
  const { status: result, path } = fileResult(value)
  if (result === 'saved') return 'ZIP salvo em ' + path
  if (result === 'cancelled') return 'Operação cancelada. Nada mudou.'
  if (result === 'invalid')
    return 'ZIP inválido. Escolha uma cópia do Finder de até 20 MB.'
  if (result === 'denied' || result === 'expired')
    return 'Autorização recusada ou expirada. Confirme a Conta novamente e refaça a operação.'
  if (result === 'unavailable')
    return 'Destino indisponível. Escolha outra pasta ou use Baixar meus dados no site.'
  return 'Transferência interrompida. Confira a conexão e o espaço livre, descarte arquivos incompletos e tente novamente.'
}

const openPage = (url: string) =>
  void Linking.openURL(url).catch(() =>
    toast('Não foi possível abrir o navegador.'),
  )

export function AccountZip({
  person,
  picker,
}: {
  person: string
  picker?: (open: boolean) => void
}) {
  const paired = !!picker
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>({ kind: 'ready' })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(
    () => () => {
      if (!paired) void device.accountZip('{"action":"clear"}', false)
    },
    [paired],
  )
  const request = (action: string, fields: Record<string, string> = {}) =>
    device.accountZip(JSON.stringify({ action, person, ...fields }), paired)
  async function run(status: string, work: () => Promise<void>) {
    if (busy) return
    setBusy(status)
    setMessage('')
    try {
      await work()
    } catch {
      setMessage(outcome('interrupted'))
    }
    picker?.(false)
    setBusy('')
  }
  async function select(operation: Operation) {
    picker?.(true)
    setStep({ kind: 'ready' })
    if (operation === 'backup') {
      setMessage(outcome(await request('backup')))
      if (!paired) void request('clear')
      return
    }
    const file = await device.pickImport().catch(() => undefined)
    if (!file) {
      if (!paired) void request('clear')
      setMessage(
        file === null
          ? outcome('cancelled')
          : 'Não foi possível ler o ZIP. Escolha outro arquivo de até 20 MB ou use o site.',
      )
      return
    }
    const { selection, original } = JSON.parse(file) as {
      selection: string
      original: string
    }
    setBusy('Validando ' + original + '…')
    const result = await request('preview', { selection })
    if (result.startsWith('{'))
      setStep({ kind: 'preview', preview: JSON.parse(result) as Preview })
    else {
      setMessage(outcome(result))
      if (!paired) void request('clear')
    }
  }
  async function authorize(operation: Operation, asked: boolean) {
    if (paired) return select(operation)
    if (!asked) {
      const reply = await request('start')
      const challenge = JSON.parse(reply) as { code: string; url: string }
      setStep({ kind: 'identity', operation, challenge })
      await Linking.openURL(challenge.url)
      return
    }
    const status = await request('poll')
    if (status === 'done') return select(operation)
    if (status !== 'pending') setStep({ kind: 'ready' })
    setMessage(
      status === 'pending'
        ? 'Aguardando confirmação no navegador.'
        : outcome(status),
    )
  }
  async function finish(preview: Preview, apply: boolean) {
    setStep({ kind: 'ready' })
    const result = await request(apply ? 'restore' : 'cancel', {
      token: preview.token,
    })
    if (!paired) void request('clear')
    if (!apply) {
      setMessage(outcome('cancelled'))
      return
    }
    if (result.startsWith('{'))
      setStep({ kind: 'done', report: (JSON.parse(result) as Preview).report })
    else
      setMessage(
        result === 'interrupted'
          ? 'Não foi possível confirmar o resultado. Confira o Histórico e faça uma nova prévia antes de repetir.'
          : outcome(result),
      )
  }
  const cancel = () =>
    void run('Cancelando…', async () => {
      if (step.kind === 'preview') await finish(step.preview, false)
      else {
        setStep({ kind: 'ready' })
        setMessage(outcome('cancelled'))
        if (!paired) await request('clear')
      }
    })
  return (
    <View className="gap-2.5">
      {button(open ? 'Fechar backup' : 'Backup da Conta em ZIP', () => {
        if (!busy) {
          if (open) cancel()
          setOpen(!open)
          setMessage('')
        }
      })}
      {open && (
        <>
          <Text className={body}>
            Conta de @{person}. O ZIP completo contém dados privados. Salve em
            uma pasta segura. O CSV de uma Pessoa não restaura a Conta.
          </Text>
          <Text className={body}>
            Você também pode baixar ou restaurar pelo site em Meu gosto → Meus
            dados.
          </Text>
          {!!(busy || message) && (
            <Text accessibilityLiveRegion="polite" className={body}>
              {busy || message}
            </Text>
          )}
          {!busy && (
            <>
              {step.kind === 'done' && <Details report={step.report} done />}
              {(step.kind === 'ready' || step.kind === 'done') && (
                <>
                  {button('Salvar ZIP completo', () => {
                    setMessage('')
                    setStep({ kind: 'identity', operation: 'backup' })
                  })}
                  {button('Restaurar de um ZIP', () => {
                    setMessage('')
                    setStep({ kind: 'identity', operation: 'preview' })
                  })}
                </>
              )}
              {step.kind === 'identity' && (
                <>
                  <Text className={body}>
                    {paired
                      ? 'Conta autorizada'
                      : 'Confirme sua identidade no navegador'}{' '}
                    para{' '}
                    {step.operation === 'backup'
                      ? 'escolher a pasta e salvar o ZIP'
                      : 'escolher o ZIP e ver a prévia'}
                    .
                  </Text>
                  {step.challenge && (
                    <>
                      {button(
                        'Abrir o navegador',
                        openPage.bind(null, step.challenge.url),
                      )}
                      <HiddenCode
                        television={false}
                        link="Mostrar o código"
                        code={step.challenge.code}
                        help="Confira se o navegador mostra este mesmo código:"
                      />
                    </>
                  )}
                  {button(
                    step.challenge
                      ? 'Já confirmei'
                      : 'Confirmar Conta de @' + person,
                    () =>
                      void run(
                        step.operation === 'backup'
                          ? 'Aguardando autorização e destino para salvar…'
                          : 'Aguardando autorização e escolha do ZIP…',
                        () => authorize(step.operation, !!step.challenge),
                      ),
                  )}
                  {button('Cancelar', cancel)}
                </>
              )}
              {step.kind === 'preview' && (
                <>
                  <Details report={step.preview.report} done={false} />
                  {button(
                    'Confirmar restauração em @' + person,
                    () =>
                      void run('Restaurando…', () =>
                        finish(step.preview, true),
                      ),
                  )}
                  {button('Cancelar restauração', cancel)}
                </>
              )}
            </>
          )}
        </>
      )}
    </View>
  )
}
