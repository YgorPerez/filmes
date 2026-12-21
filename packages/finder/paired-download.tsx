import { Fragment, useState, type ReactNode } from 'react'

export type DownloadPreview = {
  name: string
  phones: { id: string; name: string }[]
  items: {
    id: string
    title: string
    reports: { device: string; status: string; operation?: string }[]
  }[]
}
const labels = new Map([
  ['requested', 'Pedido enviado. Abra o Finder no celular com esta Pessoa.'],
  ['received', 'Recebido no celular. Aguardando download.'],
  ['queued', 'Na fila do celular'],
  ['wifi', 'Aguardando Wi-Fi'],
  ['offline', 'Sem conexão no celular'],
  ['failed', 'Falhou. Tente de novo em Downloads no celular.'],
  ['removed', 'Cancelado ou removido no celular'],
  ['ready', 'Disponível offline no celular'],
])

export function PairedDownload({
  request,
  season,
  button,
  message,
}: {
  season?: number
  request: (body: Record<string, unknown>) => Promise<DownloadPreview>
  button: (label: string, run: () => void) => ReactNode
  message: (text: string) => ReactNode
}) {
  const [whole, setWhole] = useState(false)
  const [preview, setPreview] = useState<DownloadPreview>()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  function load(destination?: string, all = whole) {
    setWhole(all)
    setPending(true)
    const retry = preview?.items.flatMap((item) =>
      item.reports.flatMap((report) =>
        report.device === destination && report.operation
          ? [report.operation]
          : [],
      ),
    )
    void request({ destination, retry, whole: all })
      .then(
        (data) => {
          setPreview(data)
          setFailed(false)
        },
        () => setFailed(true),
      )
      .finally(() => setPending(false))
  }
  if (pending) return message('Consultando pedidos…')
  if (failed)
    return (
      <>
        {message(
          'Não foi possível confirmar. Confira a conexão e o acesso à Casa.',
        )}
        {button('Consultar pedidos', () => load())}
      </>
    )
  if (!preview) return button('Baixar no celular', () => load())
  const { name, phones, items } = preview
  return (
    <>
      {message('Download para ' + name)}
      {season &&
        button(whole ? 'Só este episódio' : 'Ver temporada ' + season, () =>
          load(undefined, !whole),
        )}
      {items.map((item) => (
        <Fragment key={item.id}>{message(item.title)}</Fragment>
      ))}
      {!phones.length &&
        message(
          'No celular Android, conecte o Finder à mesma Casa e abra as Prateleiras. Depois, atualize aqui.',
        )}
      {phones.map((phone) => {
        const reports = items.map((item) => ({
          ...item,
          status: item.reports.find((r) => r.device === phone.id)?.status,
        }))
        const missing = reports.filter(
          (r) => !r.status || r.status === 'removed',
        )
        return (
          <Fragment key={phone.id}>
            {message(phone.name)}
            {reports.map(
              ({ id, title, status }) =>
                status && (
                  <Fragment key={id}>
                    {message(
                      (items.length > 1 ? title + ' · ' : '') +
                        (labels.get(status) ?? status),
                    )}
                  </Fragment>
                ),
            )}
            {!!missing.length &&
              button(
                'Enviar ' +
                  (missing.length < items.length ? 'faltantes ' : '') +
                  'para ' +
                  phone.name,
                () => load(phone.id),
              )}
          </Fragment>
        )
      })}
      {button('Atualizar pedidos', () => load())}
      {button('Fechar', () => setPreview(undefined))}
    </>
  )
}
