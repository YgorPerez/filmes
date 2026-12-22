import { fileResult } from './transfer'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { FinderDevice } from './device'
import { Choice, label } from './access'
import { body } from './cinema'

const formats = [
  ['imdb', 'Notas · IMDb'],
  ['letterboxd', 'Diário · Letterboxd'],
  ['letterboxd-watchlist', 'Watchlist · Letterboxd'],
] as const

const device: {
  exportCsv(person: string, format: string, paired: boolean): Promise<string>
} = FinderDevice

function outcome(value: string) {
  const { status: result, path } = fileResult(value)
  if (result === 'saved')
    return 'CSV salvo. Em Arquivos, procure na pasta escolhida por ' + path
  if (result === 'cancelled')
    return 'Exportação cancelada. Nenhum dado foi enviado.'
  if (result === 'denied')
    return 'Acesso negado. Abra o perfil correto, desbloqueie e confirme a Conta novamente.'
  if (result === 'unavailable')
    return 'Este aparelho não conseguiu abrir um destino gravável. Tente outra pasta ou use Exportar CSV no site.'
  return 'Exportação interrompida. Descarte o arquivo incompleto, confira a conexão e o espaço livre e tente de novo.'
}

export function PersonCsv({
  person,
  name,
  picker,
}: {
  person: string
  name: string
  picker?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save(format: string) {
    if (busy) return
    setBusy(true)
    picker?.(true)
    try {
      const result = await device.exportCsv(person, format, !!picker)
      setMessage(outcome(result))
    } catch {
      setMessage(outcome('interrupted'))
    }
    picker?.(false)
    setBusy(false)
  }
  return (
    <View className="gap-2">
      <Choice
        onPress={() => {
          if (!busy) {
            setOpen(!open)
            setMessage('')
          }
        }}
      >
        <Text className={label}>
          {open ? 'Fechar exportação' : 'Exportar CSV de ' + name}
        </Text>
      </Choice>
      {open && (
        <>
          <Text className={body}>
            Só os dados de {name} (@{person}). Para restaurar a Conta, use o
            backup completo em ZIP.
          </Text>
          <Text className={body}>
            Escolha o conteúdo e depois a pasta em Arquivos. Volte sem salvar
            para cancelar. Em aparelho compartilhado, quem acessa a pasta pode
            ler o CSV.
          </Text>
          {busy ? (
            <Text className={body}>Aguardando destino e salvando CSV…</Text>
          ) : (
            formats.map(([format, title]) => (
              <Choice key={format} onPress={() => void save(format)}>
                <Text className={label}>{title}</Text>
              </Choice>
            ))
          )}
          {!!message && !busy && (
            <Text accessibilityLiveRegion="polite" className={body}>
              {message}
            </Text>
          )}
        </>
      )}
    </View>
  )
}
