// 新设备自助领令牌：POST /api/acceptance/claim
// 服务器一次发两样东西——频道 key，和只对这一条频道有效的两张令牌：
//   sync   给 agent 推计划、拉结果
//   review 放进页面链接的 r= 里，给验收人改结论
// 两张都会写进本机 config.json，之后 push / pull 照常用，不需要任何人手工传令牌。
// 本机已经有频道 key 时会把它带上，尽量沿用同一条频道（三个台共用一个频道更省心）。
import { loadConfig, saveConfig, pageUrl } from './config.mjs'

const TIMEOUT_MS = 8000
const CHANNEL_RE = /^[a-z0-9]{6,40}$/

// 用户是在环境变量里自带令牌的（比如 CI），那就不要覆盖他的配置
const envTokenSet = () => Boolean(String(process.env.ACCEPTANCE_SYNC_TOKEN || '').trim())

export async function claimDevice(config, { name = '', force = false } = {}) {
  const cfg = config || (await loadConfig())
  if (!force && cfg.syncToken) {
    return {
      ok: true,
      skipped: true,
      reason: '本机已经有写令牌，不重复领取（要换一套加 --force）',
      channel: cfg.channel || '',
      pageUrl: CHANNEL_RE.test(cfg.channel || '') ? pageUrl(cfg) : ''
    }
  }
  if (!force && envTokenSet()) {
    return {
      ok: false,
      error: {
        code: 'token_from_env',
        message: '本机用 ACCEPTANCE_SYNC_TOKEN 指定了令牌，不覆盖它；要重新领就 unset 后再试'
      }
    }
  }

  let res
  try {
    res = await fetch(`${cfg.baseUrl}/api/acceptance/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: String(name || '').slice(0, 40),
        channel: CHANNEL_RE.test(cfg.channel || '') ? cfg.channel : ''
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (err) {
    return {
      ok: false,
      error: { code: err.name === 'TimeoutError' ? 'timeout' : 'network', message: err.message }
    }
  }

  const body = await res.json().catch(() => null)
  if (res.status === 404) {
    return {
      ok: false,
      error: {
        code: 'claim_not_supported',
        message: '服务器还没开自助领取（/api/acceptance/claim 不存在），先让维护者升级验收台中转服务'
      }
    }
  }
  if (res.status === 429) {
    return {
      ok: false,
      error: { code: 'claim_rate_limited', message: '领取太频繁，隔一会儿再试（同一来源每小时有次数上限）' }
    }
  }
  if (!res.ok || !body?.ok || !body?.data?.channel || !body?.data?.syncToken) {
    return {
      ok: false,
      status: res.status,
      error: body?.error || { code: 'claim_failed', message: `HTTP ${res.status}` }
    }
  }

  cfg.channel = String(body.data.channel).trim().toLowerCase()
  cfg.syncToken = String(body.data.syncToken).trim()
  if (body.data.reviewToken) cfg.reviewToken = String(body.data.reviewToken).trim()
  await saveConfig(cfg)
  return {
    ok: true,
    claimed: true,
    channel: cfg.channel,
    syncToken: cfg.syncToken,
    reviewToken: cfg.reviewToken,
    pageUrl: pageUrl(cfg)
  }
}