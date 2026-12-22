import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body, alert } from './cinema'
import { SectionTitle } from './page-parts'
import type { SessionAccess, SessionResponse, Report } from './session-access'

const levels = {
  liked: 'Gostou',
  neutral: 'Neutro',
  disliked: 'Não gostou',
} as const

export function TellSession({
  access,
  session,
  film,
  primary = false,
  preferred = false,
}: {
  access: SessionAccess
  session: string
  film?: string
  /** Telling how it went is what this page is for now. */
  primary?: boolean
  /** The TV's focus lands on it. */
  preferred?: boolean
}) {
  const [draft, edit] = useState<SessionResponse>()
  const [busy, wait] = useState(false)
  const [message, notice] = useState('')
  const [failed, fail] = useState(false)
  async function run(save: boolean) {
    if (busy) return
    wait(true)
    fail(false)
    notice('')
    try {
      if (save && draft?.rating) {
        await access.tell(session, {
          film: draft.film,
          rating: draft.rating,
          reports: draft.reports.filter((r) =>
            draft.others.some((o) => o.person === r.person),
          ),
        })
        edit(undefined)
        notice('Resposta gravada.')
      } else {
        const stored = await access.response(session)
        if (film && stored.film !== film)
          notice('Este filme não é o escolhido da Sessão.')
        else edit(stored)
      }
    } catch {
      fail(true)
    }
    wait(false)
  }
  return (
    <View className="gap-2">
      {failed && (
        <Text className={alert}>
          Não deu para concluir. Confira a Sessão e tente novamente.
        </Text>
      )}
      {!!message && <Text className={body}>{message}</Text>}
      {!draft ? (
        <Choice
          primary={primary}
          preferred={preferred}
          onPress={() => void run(false)}
        >
          <Text className={primary ? primaryLabel : label}>
            Contar como foi
          </Text>
        </Choice>
      ) : (
        <>
          <SectionTitle>{draft.title}</SectionTitle>
          <Text className={body}>
            Nota de {draft.name}
            {draft.rating ? ' • ' + draft.rating + ' de 10' : ''}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((rating) => (
              <Choice
                key={rating}
                selected={rating === draft.rating}
                onPress={() => edit({ ...draft, rating })}
              >
                <Text className={label}>{rating}</Text>
              </Choice>
            ))}
          </View>
          {draft.others.map(({ person, name }) => (
            <View key={person} className="gap-2">
              <Text className={body}>Relato sobre {name} (opcional)</Text>
              <View className="flex-row flex-wrap gap-2">
                {(Object.keys(levels) as Report['level'][]).map((level) => {
                  const selected = draft.reports.some(
                    (r) => r.person === person && r.level === level,
                  )
                  return (
                    <Choice
                      key={level}
                      selected={selected}
                      onPress={() =>
                        edit({
                          ...draft,
                          reports: [
                            ...draft.reports.filter((r) => r.person !== person),
                            ...(selected ? [] : [{ person, level }]),
                          ],
                        })
                      }
                    >
                      <Text className={label}>{levels[level]}</Text>
                    </Choice>
                  )
                })}
              </View>
            </View>
          ))}
          {draft.reports
            .filter((r) => !draft.others.some((o) => o.person === r.person))
            .map((r) => (
              <Text key={r.person} className={body}>
                Relato sobre {r.person} • {levels[r.level]}
              </Text>
            ))}
          {draft.rating !== null && !busy && (
            <Choice primary onPress={() => void run(true)}>
              <Text className={primaryLabel}>
                {draft.reports.some((r) =>
                  draft.others.some((o) => o.person === r.person),
                )
                  ? 'Gravar e fechar a Sessão'
                  : 'Gravar resposta'}
              </Text>
            </Choice>
          )}
          {!busy && (
            <Choice onPress={() => edit(undefined)}>
              <Text className={label}>Agora não</Text>
            </Choice>
          )}
        </>
      )}
      {busy && <Text className={body}>Aguarde…</Text>}
    </View>
  )
}
