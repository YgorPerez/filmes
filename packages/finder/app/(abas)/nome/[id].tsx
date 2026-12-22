import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Name() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RoutePage path={`/nome/${id}`} />
}
