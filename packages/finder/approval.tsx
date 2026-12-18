import { useState, type ReactNode } from 'react'

export function ApprovalForm({
  id,
  slug,
  personal,
  field,
  submit,
}: {
  id: string
  slug: string
  personal?: string
  field: string
  submit: (label: string) => ReactNode
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const label = personal
    ? 'Autorizar minha Conta no aparelho'
    : 'Administrar no aparelho'
  return (
    <details>
      <summary className="cursor-pointer py-sm underline">
        {label} {id.slice(-4).toUpperCase()}
      </summary>
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (busy) return
          setBusy(true)
          setError('')
          const form = event.currentTarget
          try {
            const result = await fetch(form.action, {
              method: 'POST',
              body: new FormData(form),
            })
            if (
              result.ok &&
              result.redirected &&
              new URL(result.url).origin === location.origin
            ) {
              location.assign(result.url)
              return
            }
            setError(
              'Código inválido ou expirado. Confira o aparelho e solicite outro código no Finder.',
            )
          } catch {
            setError('Não foi possível enviar o código. Tente novamente.')
          }
          setBusy(false)
        }}
        action="/api/tv/aprovar"

        method="post"
        className="flex flex-col gap-md"
      >
        {personal ? (
          <>
            <input type="hidden" name="personal" value={personal} />
            <p>
              Quem estiver com o aparelho poderá abrir ou fechar seu Perfil (@
              {personal}) e mostrar ou ocultar seu Histórico. Confira o aparelho
              e o código. A autorização termina ao sair ou após 5 minutos sem
              atividade.
            </p>
          </>
        ) : (
          <p>
            Quem estiver com o aparelho poderá mudar o nome, os membros, os
            aparelhos, o acesso e os serviços desta Casa. A autorização termina
            ao sair ou após 5 minutos sem atividade.
          </p>
        )}
        <input type="hidden" name="device" value={id} />
        <input type="hidden" name="household" value={slug} />
        <label className="flex flex-col gap-xs">
          {personal ? 'Código da Conta' : 'Código de administração'}
          <input
            name="code"
            className={field}
            placeholder={personal ? 'EU-…' : 'ADM-…'}
            required
            maxLength={14}
            autoComplete="off"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {busy ? (
          <p role="status">Autorizando…</p>
        ) : (
          submit(
            personal
              ? 'Autorizar o celular na minha Conta'
              : 'Autorizar administração',
          )
        )}
      </form>
    </details>
  )
}
