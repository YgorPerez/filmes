import { useEffect, useState } from 'react'
import { Alert, Image, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body, heading } from './cinema'
import {
  REVIEW_PATH,
  TASTE_PATH,
  SITE_PAGES,
  type SitePath,
} from './site-pages'

/** "No site" in Você (#2173): Importar, the Casa's settings and Baixar meus dados open in the browser, signed in. */
export function SiteLinks({
  open,
}: {
  open: (path: SitePath) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  async function press(path: SitePath) {
    if (busy) return
    setBusy(true)
    const failed = await open(path).then(
      () => false,
      () => true,
    )
    setBusy(false)
    if (failed) Alert.alert('Não foi possível abrir o site.')
  }
  return (
    <>
      <Text accessibilityRole="header" className={label}>
        No site
      </Text>
      <Text className={body}>Abre no navegador, já com a sua Conta.</Text>
      {(
        [
          {
            label: 'Meu gosto',
            path: TASTE_PATH,
            hint: 'Notas, Vetos e Programas',
          },
          {
            label: 'Retrospectiva',
            path: REVIEW_PATH,
            hint: 'Seu ano em filmes e séries',
          },
          ...SITE_PAGES,
        ] as const
      ).map((page) => (
        <Choice key={page.path} onPress={() => void press(page.path)}>
          <Text className={label}>{page.label}</Text>
          <Text className={body}>{page.hint}</Text>
        </Choice>
      ))}
    </>
  )
}

type SiteQr = { url: string; qr: string }

/** "No celular" on the TV (#2173): a QR of each admin page of the site, which the phone that reads it opens; she
 * signs in there with her own Google, since the TV holds no one's sign-in. */
export function SiteQrScreen({
  target,
  qr,
  back,
}: {
  target?: SitePath
  qr: (path: SitePath) => Promise<SiteQr>
  back: () => void
}) {
  const [path, setPath] = useState<SitePath>(target ?? SITE_PAGES[0]!.path)
  if (target)
    return (
      <>
        <PageQr path={target} qr={qr} />
        <Choice quiet onPress={back}>
          <Text className={label}>Voltar</Text>
        </Choice>
      </>
    )
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        No celular
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {SITE_PAGES.map((page) => (
          <Choice
            key={page.path}
            selected={page.path === path}
            onPress={() => setPath(page.path)}
          >
            <Text className={label}>{page.label}</Text>
          </Choice>
        ))}
      </View>
      <PageQr key={path} path={path} qr={qr} />
      <Choice quiet onPress={back}>
        <Text className={label}>Voltar</Text>
      </Choice>
    </>
  )
}

/** One page's QR, read when it shows. */
function PageQr({
  path,
  qr,
}: {
  path: SitePath
  qr: (path: SitePath) => Promise<SiteQr>
}) {
  const [shown, setShown] = useState<SiteQr | 'failed'>()
  useEffect(() => {
    let live = true
    qr(path).then(
      (next) => live && setShown(next),
      () => live && setShown('failed'),
    )
    return () => {
      live = false
    }
  }, [qr, path])
  if (shown === 'failed')
    return (
      <Text accessibilityRole="alert" className={body}>
        Não foi possível mostrar o QR. Tente de novo.
      </Text>
    )
  if (!shown) return null
  return (
    <View style={{ flexDirection: 'row', gap: 32 }}>
      <Image
        source={{ uri: shown.qr }}
        accessibilityLabel={'QR para abrir no celular: ' + shown.url}
        style={{ width: 200, height: 200 }}
      />
      <View style={{ flex: 1 }}>
        <Text className={body}>
          Leia o QR com o celular ou abra {shown.url}. Entre com a sua Conta do
          Google, se o celular pedir.
        </Text>
      </View>
    </View>
  )
}
