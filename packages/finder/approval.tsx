import { useEffect, useRef, useState, type ReactNode } from 'react'

export function ApprovalForm({
  id,
  slug,
  personal,
  keeper,
  code,
  holder,
  field,
  submit,
}: {
  id: string
  slug: string
  personal?: string
  keeper?: boolean
  /** The code of the QR that opened the page (#3039): the form comes open
   * with it filled in, and the person still confirms. */
  code?: string
  holder: string
  field: string
  submit: (label: string) => ReactNode
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (code) form.current?.scrollIntoView({ block: 'center' })
  }, [code])
  const label = keeper
    ? 'Autorizar só o PIN de @' + personal + ' no aparelho'
    : personal
      ? 'Autorizar minha Conta no aparelho'
      : 'Administrar no aparelho'
  return (
    <details ref={form} open={Boolean(code)}>
      <summary className="cursor-pointer py-2 underline">{label}</summary>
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
        className="flex flex-col gap-2.5"
      >
        <p>Confirmar Conta de @{holder}</p>
        {keeper && personal ? (
          <>
            <input type="hidden" name="personal" value={personal} />
            <input type="hidden" name="keeper" value="sim" />
            <p>
              Quem estiver no aparelho poderá criar, trocar ou remover o PIN de
              @{personal}. Sem PIN, qualquer pessoa da Casa poderá usar o
              perfil. A autorização dura até 5 minutos.
            </p>
          </>
        ) : personal ? (
          <>
            <input type="hidden" name="personal" value={personal} />
            <p>
              Quem estiver com o aparelho poderá abrir ou fechar seu Perfil (@
              {personal}), mostrar ou ocultar seu Diário e alterar ou remover
              seu PIN. Se você é Dono e o aparelho é uma TV, ela também pode
              mostrar o QR que entra na Casa. A TV também mostra quais serviços
              você conectou, como o Simkl, e pode conectar outro; o código que
              ela mostrar para isso vale até vencer. Confira o aparelho e o
              código. A autorização termina ao sair ou após 5 minutos sem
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
        <label className="flex flex-col gap-1.5">
          {personal ? 'Código da Conta' : 'Código de administração'}
          <input
            name="code"
            className={field}
            placeholder={personal ? 'EU-…' : 'ADM-…'}
            defaultValue={code}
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
              ? keeper
                ? 'Autorizar somente o PIN'
                : 'Autorizar o aparelho na minha Conta'
              : 'Autorizar administração',
          )
        )}
      </form>
    </details>
  )
}
