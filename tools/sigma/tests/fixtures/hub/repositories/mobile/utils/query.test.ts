import { useQuery } from '@tanstack/react-query'

process.env.EXPO_PUBLIC_TEST_URL = 'http://localhost'
export const probe = useQuery
