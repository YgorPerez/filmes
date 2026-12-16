import { useState, type ReactNode } from 'react'
import { ink } from './cinema'
import { Pressable, Text, TextInput, View } from 'react-native'
import { HouseholdSignIn, ProfilePicker, ViewerRating } from './screens'
import type { Profile } from './client'

export function Choice({
  onPress,
  children,
  accessibilityLabel,
  excluded,
  primary = false,
  preferred = false,
  width,
}: {
  onPress: () => void
  children: ReactNode
  accessibilityLabel?: string
  excluded?: boolean
  primary?: boolean
  preferred?: boolean
  width?: number
}) {
  return (
    <Pressable
      focusable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hasTVPreferredFocus={preferred}
      onPress={onPress}
      style={({ pressed, focused }) => ({
        width,
        minHeight: 50,
        justifyContent: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 3,
        borderColor: focused ? '#f6eff2' : 'transparent',
        backgroundColor: excluded
          ? '#f8e9ed'
          : pressed || primary
            ? '#d42855'
            : focused
              ? '#46363f'
              : '#2a1f25',
        gap: 8,
      })}
    >
      {children}
    </Pressable>
  )
}
export const label = { ...ink, fontSize: 17 }
export function Credential({
  limit,
  title,
  value,
  change,
  secret,
  television,
}: {
  limit?: number
  title: string
  value: string
  change: (value: string) => void
  secret: boolean
  television: boolean
}) {
  const [editing, setEditing] = useState(false)
  if (television && !editing)
    return (
      <Choice preferred={!secret && !value} onPress={() => setEditing(true)}>
        <Text style={label}>
          {value ? (secret ? '••••••••' : value) : title}
        </Text>
      </Choice>
    )
  return (
    <TextInput
      accessibilityLabel={title}
      placeholder={title}
      placeholderTextColor="#d8ccd0"
      autoFocus={television}
      secureTextEntry={secret}
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={limit ?? (secret ? 128 : 48)}
      value={value}
      onChangeText={change}
      onBlur={() => setEditing(false)}
      style={{
        ...label,
        padding: 12,
        backgroundColor: '#2c1f28',
        borderRadius: 12,
        alignSelf: 'stretch',
      }}
    />
  )
}

export function Login({
  television,
  signIn,
  refused,
  pair,
}: {
  television: boolean
  signIn: (identifier: string, password: string) => void
  refused?: boolean
  pair: () => void
}) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  return (
    <>
      <Text
        accessibilityRole="header"
        style={{ ...label, fontSize: 28, fontWeight: 'bold' }}
      >
        Acesso da Casa
      </Text>
      {refused && (
        <Text accessibilityRole="alert" style={label}>
          Confira o identificador e a senha da Casa.
        </Text>
      )}
      <HouseholdSignIn
        setting={false}
        field={(name, title) => (
          <Credential
            key={name}
            television={television}
            title={title}
            secret={name === 'senha'}
            value={name === 'senha' ? password : identifier}
            change={name === 'senha' ? setPassword : setIdentifier}
          />
        )}
        submit={(title) => (
          <Choice primary onPress={() => signIn(identifier, password)}>
            <Text style={label}>{title}</Text>
          </Choice>
        )}
      />
      <Choice onPress={pair}>
        <Text style={label}>
          {television ? 'Entrar com QR' : 'Entrar pelo navegador'}
        </Text>
      </Choice>
    </>
  )
}

export function PinPrompt({
  profile,
  unlock,
  done,
  cancel,
  television,
}: {
  profile: Pick<Profile, 'person' | 'name'>
  unlock: (person: string, pin: string) => Promise<void>
  done: () => void
  cancel: () => void
  television: boolean
}) {
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState<'idle' | 'failed' | 'busy'>('idle')
  return (
    <>
      <Text style={label}>PIN de {profile.name}</Text>
      {status === 'failed' && (
        <Text accessibilityRole="alert" style={label}>
          Confira o PIN ou tente de novo em um minuto.
        </Text>
      )}
      <Credential
        television={television}
        title="PIN de 4 dígitos"
        secret
        value={pin}
        change={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))}
      />
      {status !== 'busy' && (
        <>
          <Choice
            onPress={() => {
              setPin('')
              setStatus('busy')
              void unlock(profile.person, pin).then(done, () =>
                setStatus('failed'),
              )
            }}
          >
            <Text style={label}>Desbloquear</Text>
          </Choice>
          <Choice onPress={cancel}>
            <Text style={label}>Cancelar</Text>
          </Choice>
        </>
      )}
    </>
  )
}

export function Viewers({
  unlock,
  television,
  profiles,
  choose,
}: {
  unlock: (person: string, pin: string) => Promise<void>
  television: boolean
  profiles: Profile[]
  choose: (viewers: Profile[], chooser: Profile) => void
}) {
  const [pending, setPending] = useState<{
    viewers: Profile[]
    chooser: Profile
  }>()
  const locked = pending?.viewers.find((p) => p.locked)
  function start(viewers: Profile[], chooser: Profile) {
    if (viewers.some((p) => p.locked)) setPending({ viewers, chooser })
    else choose(viewers, chooser)
  }
  if (locked && pending)
    return (
      <PinPrompt
        key={locked.person}
        profile={locked}
        unlock={unlock}
        television={television}
        cancel={() => setPending(undefined)}
        done={() =>
          start(
            pending.viewers.map((p) =>
              p === locked ? { ...p, locked: false } : p,
            ),
            pending.chooser,
          )
        }
      />
    )

  return (
    <ProfilePicker
      profiles={profiles}
      choice={(profile, selected, toggle) => (
        <Choice
          key={profile.person}
          preferred={profile === profiles[0]}
          onPress={
            selected === undefined ? () => start([profile], profile) : toggle
          }
        >
          <Text
            accessible={false}
            style={{
              ...ink,
              alignSelf: 'center',
              textAlign: 'center',
              fontSize: 28,
              backgroundColor: '#46363f',
              height: 56,
              width: 56,
              lineHeight: 56,
              borderRadius: 28,
            }}
          >
            {profile.name.slice(0, 1).toUpperCase()}
          </Text>
          <Text style={{ ...label, textAlign: 'center' }}>
            {profile.name}
            {profile.locked ? ' · PIN' : ''}
          </Text>
          {selected !== undefined && (
            <Text style={{ color: '#ffcb6b' }}>
              {selected ? '✓ Presente' : 'Selecionar'}
            </Text>
          )}
        </Choice>
      )}
      mode={(title, toggle, active) => (
        <Choice onPress={toggle}>
          <Text style={label}>
            {active ? '✓ ' : ''}
            {title}
          </Text>
        </Choice>
      )}
      submit={(title, group, chooser) => (
        <Choice onPress={() => start(group, chooser)}>
          <Text style={label}>{title}</Text>
        </Choice>
      )}
    />
  )
}

export function Ratings({
  viewers,
  save,
}: {
  viewers: Profile[]
  save: (ratings: Record<string, number>) => Promise<void>
}) {
  const [status, setStatus] = useState<
    'idle' | 'editing' | 'saving' | 'saved' | 'failed'
  >('idle')
  const [ratings, setRatings] = useState<Record<string, number>>({})
  const [index, setIndex] = useState(0)
  const viewer = viewers[index]
  function advance(rating?: number) {
    if (rating) setRatings({ ...ratings, [viewer.person]: rating })
    setIndex(index + 1)
  }
  if (status === 'saved') return <Text style={label}>Assistida salva.</Text>
  if (status === 'idle')
    return (
      <Choice onPress={() => setStatus('editing')}>
        <Text style={label}>
          {viewers.length === 1
            ? 'Registrar que assisti'
            : 'Registrar que assistimos'}
        </Text>
      </Choice>
    )
  if (viewer)
    return (
      <ViewerRating
        key={viewer.person}
        viewer={viewer}
        scale={(title) => (
          <View style={{ gap: 8 }}>
            <Text style={label}>{title} (opcional)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {Array.from({ length: 10 }, (_, i) => (
                <Choice
                  key={i}
                  preferred={i === 0}
                  onPress={() => advance(i + 1)}
                >
                  <Text style={label}>{i + 1}</Text>
                </Choice>
              ))}
            </View>
          </View>
        )}
        skip={(title) => (
          <Choice onPress={() => advance()}>
            <Text style={label}>{title}</Text>
          </Choice>
        )}
      />
    )
  return (
    <>
      {viewers.map(({ person, name }) => (
        <Text key={person} style={label}>
          {name} · {ratings[person] ?? 'Sem nota'}
        </Text>
      ))}
      {status === 'failed' && (
        <Text style={label}>
          Não foi possível salvar. Confira o acesso da Casa.
        </Text>
      )}
      {status !== 'saving' && (
        <Choice
          onPress={() => {
            setRatings({})
            setIndex(0)
            setStatus('editing')
          }}
        >
          <Text style={label}>Rever notas</Text>
        </Choice>
      )}
      {status !== 'saving' && (
        <Choice
          onPress={() => {
            setStatus('saving')
            void save(ratings).then(
              () => setStatus('saved'),
              () => setStatus('failed'),
            )
          }}
        >
          <Text style={label}>Salvar</Text>
        </Choice>
      )}
    </>
  )
}
