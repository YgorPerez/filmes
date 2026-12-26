import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Studio() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RoutePage path={`/estudio/${id}`} />
}
