import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Film() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RoutePage path={`/filme/${id}`} />
}
