import { useState, type ReactNode } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { HouseholdSignIn, ProfilePicker } from './screens'
import type { Profile } from './client'

export function Choice({
  onPress,
  children,
  preferred = false,
  width,
}: {
  onPress: () => void
  children: ReactNode
  preferred?: boolean
  width?: number
}) {
  return (
    <Pressable
      focusable
      hasTVPreferredFocus={preferred}
      onPress={onPress}
      style={({ pressed, focused }) => ({
        width,
        padding: 10,
        borderRadius: 12,
        borderWidth: 3,
        borderColor: focused ? '#ffcb6b' : 'transparent',
        backgroundColor: pressed ? '#9b1843' : '#2c1f28',
        gap: 8,
      })}
    >
      {children}
    </Pressable>
  )
}
export const label = { color: 'white', fontSize: 18 }
function Credential({
  title,
  value,
  change,
  secret,
  television,
}: {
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
      maxLength={secret ? 128 : 48}
      value={value}
      onChangeText={change}
      onBlur={() => setEditing(false)}
      style={{
        ...label,
        padding: 12,
        backgroundColor: '#2c1f28',
        borderRadius: 12,
        width: 280,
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
          <Choice onPress={() => signIn(identifier, password)}>
            <Text style={{ ...label, color: '#ffcb6b' }}>{title}</Text>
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
  choose: (viewers: Profile[]) => void
}) {
  const [group, setGroup] = useState<Profile[]>()
  const [pending, setPending] = useState<Profile[]>()
  const locked = pending?.find((p) => p.locked)
  function start(viewers: Profile[]) {
    if (viewers.some((p) => p.locked)) setPending(viewers)
    else choose(viewers)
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
            pending.map((p) => (p === locked ? { ...p, locked: false } : p)),
          )
        }
      />
    )

  return (
    <>
      <ProfilePicker
        profiles={profiles}
        choice={(profile) => {
          const selected = group?.includes(profile)
          return (
            <Choice
              key={profile.person}
              preferred={profile === profiles[0]}
              onPress={() => {
                if (!group) start([profile])
                else
                  setGroup(
                    selected
                      ? group.filter((item) => item !== profile)
                      : [...group, profile],
                  )
              }}
            >
              <Text style={label}>
                {profile.name}
                {profile.locked ? ' · PIN' : ''}
              </Text>
              {group && (
                <Text style={{ color: '#ffcb6b' }}>
                  {selected ? '✓ Presente' : 'Selecionar'}
                </Text>
              )}
            </Choice>
          )
        }}
      />
      {profiles.length > 1 && (
        <Choice onPress={() => setGroup(group ? undefined : [])}>
          <Text style={label}>
            {group ? 'Assistir sozinho' : 'Assistir em grupo'}
          </Text>
        </Choice>
      )}
      {group && group.length >= 2 && (
        <Choice onPress={() => start(group)}>
          <Text style={label}>Continuar com {group.length} pessoas</Text>
        </Choice>
      )}
    </>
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
  return (
    <>
      {viewers.map(({ person, name }) => (
        <View key={person} style={{ gap: 8 }}>
          <Text style={label}>Nota de {name} (opcional)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <Choice
                key={n}
                onPress={() =>
                  setRatings({
                    ...ratings,
                    [person]: ratings[person] === n ? 0 : n,
                  })
                }
              >
                <Text
                  style={{
                    ...label,
                    color: ratings[person] === n ? '#ffcb6b' : 'white',
                  }}
                >
                  {ratings[person] === n ? '✓ ' : ''}
                  {n}
                </Text>
              </Choice>
            ))}
          </View>
        </View>
      ))}
      {status === 'failed' && (
        <Text style={label}>
          Não foi possível salvar. Confira o acesso da Casa.
        </Text>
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
