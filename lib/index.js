/** Host half of dsh-history-mirror: shared engine, Web API route, and DSH Go native panel. */
import { API_PATH, createApi, createFetchHandler } from './api.js'
import { MirrorEngine } from './engine.js'
import { registerNative } from './native.js'

export const name = 'history-mirror'

export function apply(ctx, config = {}) {
  const engine = new MirrorEngine(ctx, config)
  const api = createApi(engine)

  ctx.inject(['connection'], child => {
    const handler = createFetchHandler(api)
    child.effect(() => child.connection.fetch.register({
      path: API_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handler,
    }), 'history-mirror: api route')
  })

  ctx.inject(['dshGo'], child => {
    registerNative(child, api)
  })
}
