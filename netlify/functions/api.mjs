import { handler } from '../../server.mjs'
import { toFetch } from '../shim.mjs'

export default toFetch(handler)
export const config = { path: ['/api/*', '/health'] }
