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
  waiting = message,
  frame,
}: {
  season?: number
  request: (body: Record<string, unknown>) => Promise<DownloadPreview>
  /** `landing`: where the TV's focus goes after her last press, whose own
   * button is gone. */
  button: (label: string, run: () => void, landing: boolean) => ReactNode
  message: (text: string) => ReactNode
  /** What shows while the Casa answers. */
  waiting?: (text: string) => ReactNode
  frame?: (content: ReactNode, open: boolean) => ReactNode
}) {
  const [whole, setWhole] = useState(false)
  const [preview, setPreview] = useState<DownloadPreview>()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [asked, setAsked] = useState(false)
  const room = (content: ReactNode, open: boolean) =>
    frame ? frame(content, open) : content
  function load(destination?: string, all = whole) {
    setWhole(all)
    setPending(true)
    setAsked(true)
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
  if (pending) return room(waiting('Consultando pedidos…'), !!preview)
  if (failed)
    return room(
      <>
        {message(
          'Não foi possível confirmar. Confira a conexão e o acesso à Casa.',
        )}
        {button('Consultar pedidos', () => load(), true)}
      </>,
      true,
    )
  if (!preview)
    return room(
      button('Baixar no celular', () => load(), asked),
      false,
    )
  const { name, phones, items } = preview
  const reportOf = (item: (typeof items)[number], phone: string) =>
    item.reports.find((r) => r.device === phone)?.status
  const lacks = (phone: string) =>
    items.filter((item) => {
      const status = reportOf(item, phone)
      return !status || status === 'removed'
    })
  // The next step: the first phone that lacks something, or asking again.
  const next = phones.find((phone) => lacks(phone.id).length)?.id
  return room(
    <>
      {message('Download para ' + name)}
      {season &&
        button(
          whole ? 'Só este episódio' : 'Ver temporada ' + season,
          () => load(undefined, !whole),
          false,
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
          status: reportOf(item, phone.id),
        }))
        const missing = lacks(phone.id)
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
                phone.id === next,
              )}
          </Fragment>
        )
      })}
      {button('Atualizar pedidos', () => load(), !next)}
      {button('Fechar', () => setPreview(undefined), false)}
    </>,
    true,
  )
}
