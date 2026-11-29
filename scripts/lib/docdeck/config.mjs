import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const HOME = process.env.DOCDECK_HOME || join(homedir(), '.workbench', 'docdeck')
export const paths = {
  dir: HOME,
  data: join(HOME, 'docs.json'),
  config: join(HOME, 'config.json')
}

const DEFAULTS = {
  baseUrl: process.env.DOCDECK_BASE_URL || 'https://work.qianqianquege.com',
  channel: process.env.DOCDECK_CHANNEL || '',
  syncToken: process.env.DOCDECK_SYNC_TOKEN || '',
  // 图片中转（7002）通常和文档台同域，靠 nginx 的 /api/image 反代
  relayUrl: process.env.DOCDECK_RELAY_URL || '',
  relayToken: process.env.DOCDECK_RELAY_TOKEN || ''
}

const trimUrl = (value) => String(value || '').trim().replace(/\/+$/, '')

// 2026-11-30 起工作台换到 work.qianqianquege.com；老配置里的旧域名自动改过来。
const migrateHost = (url) =>
  String(url || '').replace(/^(https?:\/\/)(www\.)?qianqianquege\.com(?=$|[:\/])/i, '$1work.qianqianquege.com')

export async function ensureDirs() {
  await mkdir(paths.dir, { recursive: true })
}

export async function loadConfig() {
  await ensureDirs()
  let file = {}
  if (existsSync(paths.config)) {
    try {
      file = JSON.parse(await readFile(paths.config, 'utf8'))
    } catch {
      file = {}
    }
  }
  const stored = trimUrl(file.baseUrl)
  const baseUrl = migrateHost(stored || DEFAULTS.baseUrl)
  const cfg = {
    baseUrl,
    channel: String(file.channel || DEFAULTS.channel || '').trim().toLowerCase(),
    syncToken: String(file.syncToken || DEFAULTS.syncToken || ''),
    relayUrl: migrateHost(trimUrl(file.relayUrl || '')) || baseUrl,
    relayToken: String(file.relayToken || DEFAULTS.relayToken || '')
  }
  const storedRelay = trimUrl(file.relayUrl)
  if ((stored && baseUrl !== stored) || (storedRelay && cfg.relayUrl !== storedRelay)) {
    if (!process.env.DOCDECK_BASE_URL && !process.env.DOCDECK_RELAY_URL) await saveConfig(cfg)
  }
  return cfg
}

export async function saveConfig(config) {
  await ensureDirs()
  const baseUrl = trimUrl(config.baseUrl || DEFAULTS.baseUrl)
  const clean = {
    baseUrl,
    channel: String(config.channel || '').trim().toLowerCase(),
    syncToken: String(config.syncToken || ''),
    relayUrl: trimUrl(config.relayUrl || '') || baseUrl,
    relayToken: String(config.relayToken || '')
  }
  await writeFile(paths.config, JSON.stringify(clean, null, 2), 'utf8')
  return clean
}

export function requireChannel(config) {
  if (!/^[a-z0-9]{6,40}$/.test(config.channel || '')) {
    throw new Error('没有可用频道 key。先执行 dd config --channel <6–40 位小写字母或数字>')
  }
  return config.channel
}

// 文档台是纯只读页面：链接里只有 k=，没有任何回写令牌。
export function pageUrl(config) {
  requireChannel(config)
  return `${trimUrl(config.baseUrl)}/docdeck/index.html?k=${encodeURIComponent(config.channel)}#/docs`
}

export function mask(value) {
  const s = String(value || '')
  if (!s) return ''
  if (s.length <= 6) return '***'
  return `${s.slice(0, 3)}***${s.slice(-3)}`
}
