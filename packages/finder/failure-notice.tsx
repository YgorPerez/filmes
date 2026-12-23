import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { failureReports, type FailureReports } from './app-failure-report'
import { alert, body } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { SETTINGS } from './settings'
import { PreferenceSwitch } from './settings-screens'

// Relatórios de falha on the phone and the TV (#2930), the site's failure-report-choice.tsx: the strip about the
// policy on Início, and the switch in Você. Both are of the profile in use, so on a TV they change with it.

type Props = {
  person: string
  request: (action: string, data: Record<string, unknown>) => Promise<unknown>
}

/** The strip, once, for a Conta of before the policy that announced the
 * reports; none leaves before it was on the screen. */
export function FailureNotice({
  person,
  request,
  see,
}: Props & { see: () => void }) {
  const [reports, show] = useState<FailureReports | null>()
  useEffect(() => {
    let current = true
    failureReports(request, person).then(
      (next) => current && show(next),
      // Offline, or an older server: it asks again on the next visit.
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [person, request])
  const notice = reports?.notice
  useEffect(() => {
    if (notice === 'new')
      failureReports(request, person, { notice: 'shown' }).catch(
        () => undefined,
      )
  }, [notice, person, request])
  if (!notice) return null
  const close = () => {
    show(null)
    failureReports(request, person, { notice: 'closed' }).catch(() => undefined)
  }
  return (
    <View className="my-2 gap-2 self-stretch rounded-md bg-sunken p-4">
      <Text className={body}>
        A Política de privacidade mudou: quando algo falha, o Finder manda um
        relatório para a gente consertar, com o título e o arquivo que você via.
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Choice
          onPress={() => {
            close()
            see()
          }}
        >
          <Text className={label}>Ver ou desligar</Text>
        </Choice>
        <Choice onPress={close}>
          <Text className={label}>Entendi</Text>
        </Choice>
      </View>
    </View>
  )
}

/** The page of the switch, from Você and from the strip. */
export function FailureReportsScreen({
  person,
  request,
  policy,
  back,
}: Props & {
  /** Opens the Política de privacidade; none on a TV, which has no browser. */
  policy?: () => void
  back: () => void
}) {
  const [reports, show] = useState<FailureReports | null>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    failureReports(request, person).then(
      (next) => current && show(next),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [person, request])
  const change = (automatic: boolean) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    failureReports(request, person, { automatic })
      .then(show, () => setFailed(true))
      .finally(() => setBusy(false))
  }
  return (
    <>
      <BackLink label="Ajustes" onPress={back} />
      <PageTitle>{SETTINGS.reports.title}</PageTitle>
      <Text className={body}>{SETTINGS.reports.lead}</Text>
      {reports && (
        <>
          <PreferenceSwitch
            title="Mandar relatórios de falha sozinho"
            on={reports.automatic}
            toggle={() => change(!reports.automatic)}
          />
          <Text className={body}>
            {reports.automatic
              ? 'Ligado em todos os seus aparelhos.'
              : 'Desligado em todos os seus aparelhos.'}
          </Text>
        </>
      )}
      {reports === null && (
        <Text className={body}>
          Este perfil não tem uma Conta. O relatório dele vai sem dizer de quem
          é, só com a parte técnica, o título e o arquivo.
        </Text>
      )}
      {failed && (
        <>
          <Text accessibilityRole="alert" className={alert}>
            {reports
              ? 'Não deu para mudar agora. Confira a conexão e tente de novo.'
              : 'Não deu para ler esta escolha agora. Confira a conexão e tente de novo.'}
          </Text>
          {reports === undefined && (
            <Choice
              onPress={() => {
                setFailed(false)
                failureReports(request, person).then(show, () =>
                  setFailed(true),
                )
              }}
            >
              <Text className={label}>Tentar novamente</Text>
            </Choice>
          )}
        </>
      )}
      {policy ? (
        <Choice onPress={policy}>
          <Text className={label}>O que vai em um relatório</Text>
        </Choice>
      ) : (
        <Text className={body}>
          O que vai em um relatório está na Política de privacidade, em
          finder.temestudo.cloud/privacidade.
        </Text>
      )}
    </>
  )
}
