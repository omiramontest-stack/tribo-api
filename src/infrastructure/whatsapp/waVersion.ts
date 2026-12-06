import { fetchLatestBaileysVersion, fetchLatestWaWebVersion } from '@whiskeysockets/baileys'
import { logger } from '../logger/logger.js'

export type WaVersion = [number, number, number]

/**
 * Versión de WhatsApp Web que se anuncia al conectar.
 *
 * WhatsApp rechaza versiones viejas con `405 Connection Failure` ANTES de emitir el QR.
 * `fetchLatestBaileysVersion` (GitHub de Baileys) dejó de funcionar (404) y cae a la
 * versión empaquetada en la librería, que WhatsApp ya no acepta. Por eso:
 *  1. Se consulta primero web.whatsapp.com (`fetchLatestWaWebVersion`).
 *  2. Si falla, GitHub de Baileys.
 *  3. Solo se cachea una versión confirmada como actual (`isLatest`), nunca un fallback.
 */
const VERSION_TTL_MS = 60 * 60 * 1000 // 1 hora

let _cached: { version: WaVersion; fetchedAt: number } | null = null

export async function getWaVersion(now: () => number = Date.now): Promise<WaVersion> {
  if (_cached && now() - _cached.fetchedAt < VERSION_TTL_MS) return _cached.version

  const sources = [
    { name: 'web.whatsapp.com', fetch: () => fetchLatestWaWebVersion({}) },
    { name: 'baileys-github', fetch: () => fetchLatestBaileysVersion() },
  ]

  let fallback: WaVersion | null = null
  for (const source of sources) {
    try {
      const { version, isLatest } = await source.fetch()
      if (isLatest) {
        _cached = { version: version as WaVersion, fetchedAt: now() }
        return _cached.version
      }
      fallback ??= version as WaVersion
      logger.warn({ source: source.name }, '[WhatsApp] could not fetch latest WA version, trying next source')
    } catch (err) {
      logger.warn({ err, source: source.name }, '[WhatsApp] WA version source failed')
    }
  }

  // Sin fuente confiable: usar la empaquetada sin cachearla para reintentar en la próxima conexión.
  logger.warn({ version: fallback }, '[WhatsApp] using bundled WA version (may be rejected with 405)')
  if (!fallback) throw new Error('Unable to resolve a WhatsApp Web version')
  return fallback
}

/** Olvida la versión cacheada (p. ej. tras un 405: WhatsApp la rechazó). */
export function invalidateWaVersion(): void {
  _cached = null
}
