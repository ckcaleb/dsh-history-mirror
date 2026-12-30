/** Shared operation dispatch and the Web Fetch route handler. */

export const API_PATH = '/api/history-mirror'
const MAX_BODY_BYTES = 1024 * 1024

/**
 * Build the operation dispatcher used by both the Web HTTP route and the DSH Go native panel.
 */
export function createApi(engine) {
  const dispatch = async (action, payload = {}) => {
    await engine.ready()
    const input = payload && typeof payload === 'object' ? payload : {}
    switch (action) {
      case 'state':
        return await engine.state()
      case 'updateSettings': {
        const patch = input.patch && typeof input.patch === 'object' ? input.patch : {}
        const result = await engine.updateSettings(patch)
        return { settings: result.settings, changed: result.changed }
      }
      case 'publish':
        return await engine.publish()
      case 'publishSession':
        return await engine.publishSession(input.sessionId)
      case 'publishSkill':
        return await engine.publishSkill(input.name)
      case 'publishMcp':
        return await engine.publishMcp(input.name)
      case 'pull':
        return await engine.pull()
      case 'sync':
        return await engine.sync()
      case 'transcript':
        return await engine.readTranscript({ deviceId: input.deviceId, sessionId: input.sessionId })
      case 'importSession':
        return await engine.importSession({ deviceId: input.deviceId, sessionId: input.sessionId, workspaceId: input.workspaceId })
      case 'copySkill':
        return await engine.copySkill({ deviceId: input.deviceId, name: input.name, overwrite: input.overwrite === true })
      case 'copyMcp':
        return await engine.copyMcp({ deviceId: input.deviceId, name: input.name, overwrite: input.overwrite === true })
      case 'localSkills':
        return await engine.localSkills()
      case 'localMcp':
        return await engine.localMcp()
      default:
        throw new Error(`未知操作：${String(action)}`)
    }
  }
  return { dispatch }
}

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  })
}

/** Fetch handler for the Web panel on `ctx.connection.fetch` (owner peers only). */
export function createFetchHandler(api) {
  return async function handle(request) {
    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: { message: '仅支持 POST' } }, 405, { allow: 'POST' })
    }
    let raw
    try {
      raw = await request.text()
    } catch (error) {
      return jsonResponse({ ok: false, error: { message: error?.message ?? '读取请求失败' } }, 400)
    }
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, error: { message: '请求体过大' } }, 413)
    }
    let message
    try {
      message = JSON.parse(raw || '{}')
    } catch {
      return jsonResponse({ ok: false, error: { message: '请求不是有效 JSON' } }, 400)
    }
    if (!message || typeof message !== 'object' || typeof message.action !== 'string') {
      return jsonResponse({ ok: false, error: { message: '缺少 action' } }, 400)
    }
    try {
      const data = await api.dispatch(message.action, message.payload ?? {})
      return jsonResponse({ ok: true, data })
    } catch (error) {
      return jsonResponse({ ok: false, error: { message: String(error?.message ?? error) } })
    }
  }
}
