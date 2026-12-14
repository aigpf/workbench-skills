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

// 服务器拒了（401）通常是本机没有令牌，或者令牌换了频道。
// 这时就地领一套（只对这一条频道有效），存进本机 config.json 后重试一次；重试仍失败才算真失败。
async function withClaimRetry(config, send) {
  let res = await send()
  if (res.status !== 401) return res
  const got = await claimDevice(config)
  if (!got.ok || !got.claimed) return res
  res = await send()
  return res
}

export async function pushData(data, config) {
  const channel = requireChannel(config)
  const res = await withClaimRetry(config, () =>
    fetch(`${config.baseUrl}/api/acceptance/push?k=${encodeURIComponent(channel)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.syncToken ? { 'x-sync-token': config.syncToken } : {})
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(10000)
    })
  )
  return parseResponse(res)
}

export async function pullReview(config) {
  const channel = requireChannel(config)
  const res = await withClaimRetry(config, () =>
    fetch(`${config.baseUrl}/api/acceptance/review?k=${encodeURIComponent(channel)}`, {
      headers: config.syncToken ? { 'x-sync-token': config.syncToken } : {},
      signal: AbortSignal.timeout(10000)
    })
  )
  if (res.status === 503) {
    const body = await res.json().catch(() => ({}))
    return { ok: true, empty: true, message: body?.error?.message || '还没有验收结果' }
  }
  return parseResponse(res)
}

export async function health(config) {
  const channel = requireChannel(config)
  // 线上只反代 /api/，所以优先带前缀的别名；老服务器只有根路径，再退回去试一次
  for (const path of ['/api/acceptance/health', '/health']) {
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