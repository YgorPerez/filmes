import { disconnectSubmit } from '#/content/connections'
import type { ConnectionView } from '#/platform/connections'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Panel } from './ds/page-head'
import { MutationForm } from './post-form'
import { shortDate } from './dates'

// Meu gosto's Conta: "Aparelhos e apps conectados" (#2112, map #2090). Each phone signed in with her Conta and each
// MCP connector, with its name, what it may do in plain words and when it was last used; "Desconectar" asks first,
// then cuts it off at once. Null `list`: the site could not read them, and the panel says nothing.

const TEXT = {
  title: 'Aparelhos e apps conectados',
  lead: 'Celulares em que você entrou com a sua Conta e apps ligados ao Finder pelo MCP. Desconectar um deles tira o acesso na hora; para voltar, é preciso entrar de novo nele.',
  empty: 'Nenhum celular nem app conectado à sua Conta.',
  scope: {
    phone:
      'Celular: vê o seu Perfil, Histórico, Listas, Amigos, Resenhas, Estatísticas e Sessões; age por você (segue, curte, comenta, mexe nas suas Listas, vota e pede filme nas Sessões); e abre o site com a sua Conta',
    connector:
      'Conector MCP: abre Sessões, lê e grava o seu gosto e o das Pessoas que você cuida',
  },
  since: (day: string) => `Conectado em ${shortDate(day)}`,
  used: (day: string | null) =>
    day === null ? 'Ainda não usado' : `Último uso em ${shortDate(day)}`,
  disconnect: 'Desconectar',
  warning: (app: string) =>
    `${app} perde o acesso à sua Conta agora. Isto não apaga nada do seu gosto.`,
  confirm: (app: string) => `Desconectar ${app}`,
} as const

export function Connections({
  list,
}: {
  list: readonly ConnectionView[] | null
}) {
  if (list === null) return null
  return (
    <Panel id="conexoes" title={TEXT.title} lead={TEXT.lead}>
      {list.length === 0 ? (
        <p className="text-body-m text-fg-2">{TEXT.empty}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {list.map((connection) => (
            <ConnectionItem key={connection.id} connection={connection} />
          ))}
        </ul>
      )}
    </Panel>
  )
}

function ConnectionItem({ connection }: { connection: ConnectionView }) {
  const { id, app, kind, since, lastUsed } = connection
  return (
    <li className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-body-m font-bold break-words">{app}</span>
        <span className="text-body-m text-fg-2">{TEXT.scope[kind]}</span>
        <span className="text-caption text-fg-2">
          {TEXT.since(since)} · {TEXT.used(lastUsed)}
        </span>
      </div>
      <details className="group">
        <summary
          className={buttonClass({
            variant: 'secondary',
            className: 'list-none [&::-webkit-details-marker]:hidden',
          })}
        >
          {TEXT.disconnect}
        </summary>
        <div className="mt-2 flex max-w-[360px] flex-col gap-2 rounded-md bg-sunken p-4">
          <p className="text-body-m">{TEXT.warning(app)}</p>
          <MutationForm
            submit={disconnectSubmit}
            values={{ conexao: id }}
            action="/meu-gosto/conta"
          >
            <Button type="submit" variant="danger">
              {TEXT.confirm(app)}
            </Button>
          </MutationForm>
        </div>
      </details>
    </li>
  )
}
