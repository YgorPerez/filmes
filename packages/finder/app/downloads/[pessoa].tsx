import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../route-page'

export default function Library() {
  const { pessoa } = useLocalSearchParams<{ pessoa: string }>()
  return <RoutePage path={`/downloads/${pessoa}`} />
}
