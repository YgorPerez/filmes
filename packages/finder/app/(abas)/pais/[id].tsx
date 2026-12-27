import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Country() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RoutePage path={`/pais/${id}`} />
}
