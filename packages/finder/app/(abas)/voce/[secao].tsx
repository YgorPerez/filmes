import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function YouSection() {
  const { secao } = useLocalSearchParams<{ secao: string }>()
  return <RoutePage path={`/voce/${secao}`} />
}
