import { router } from 'expo-router'

export default function Settings() {
  const goHome = () => router.replace('/(tabs)')
  return null
}
