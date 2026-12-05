import { useQuery } from '@tanstack/react-query'

const endpoint = process.env.EXPO_PUBLIC_GRAPHQL_API

export const useProfile = () => useQuery({ queryKey: ['profile'], queryFn: () => fetch(`${endpoint}`).then((answer) => answer.json()) })
