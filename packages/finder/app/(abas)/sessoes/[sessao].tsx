import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Session() {
  const { sessao } = useLocalSearchParams<{ sessao: string }>()
  return <RoutePage path={`/sessoes/${sessao}`} />
}
