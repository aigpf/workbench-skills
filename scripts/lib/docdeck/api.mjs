import { requireChannel } from './config.mjs'
import { claimDevice } from './claim.mjs'

const apiError = (message, status, code) => {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

const parseResponse = async (res) => {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw apiError(body?.error?.message || `HTTP ${res.status}`, res.status, body?.error?.code || 'http_error')
  }
  return body
}

// 401 一般是本机没有写令牌：就地领一套存进 config.json，再试一次
async function withClaimRetry(config, send) {
  let res = await send()
  if (res.status !== 401) return res
  const got = await claimDevice(config)
  if (!got.ok || !got.claimed) return res
  return send()
}

export async function pushDocs(data, config) {
  const channel = requireChannel(config)
  const res = await withClaimRetry(config, () =>
    fetch(`${config.baseUrl}/api/docdeck/push?k=${encodeURIComponent(channel)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.syncToken ? { 'x-sync-token': config.syncToken } : {})
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000)
    })
  )
  return parseResponse(res)
}

export async function health(config) {
  const channel = requireChannel(config)
  // 线上只反代 /api/，所以优先带前缀的别名；老服务器只有根路径，再退回去试一次
  for (const path of ['/api/docdeck/health', '/health']) {
    const res = await fetch(`${config.baseUrl}${path}?k=${encodeURIComponent(channel)}`, {
      signal: AbortSignal.timeout(8000)
    })
    if (res.status !== 404) {
      const body = await res.json().catch(() => ({}))
      return { status: res.status, body }
    }
  }
  return { status: 404, body: {} }
}