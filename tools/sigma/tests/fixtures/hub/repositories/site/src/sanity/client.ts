import { createClient } from 'next-sanity'
import { dataset, projectId } from './env'

export const client = createClient({ projectId, dataset, useCdn: true })
