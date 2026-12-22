import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Show() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RoutePage path={`/serie/${id}`} />
}
