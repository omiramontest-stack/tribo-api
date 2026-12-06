import { randomBytes, randomUUID } from 'crypto'
import type { Pass } from '../../domain/pass/entities/Pass.js'
import type { PassDownloadTokenRepository } from '../../domain/pass/repository/PassDownloadTokenRepository.js'

const BASE62_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
/** Largo del token corto de `/dl/:token` (62^8 ≈ 2.2e14 combinaciones). */
const DOWNLOAD_TOKEN_LENGTH = 8

const MS_PER_SECOND = 1000
const MS_PER_MINUTE = 60 * MS_PER_SECOND

/** Vigencia de los links de descarga según el canal, en minutos. */
export const DOWNLOAD_LINK_TTL_MINUTES = {
  /** El SMS llega al instante y es el canal más expuesto: vida corta. */
  sms: 5,
  whatsapp: 10,
  qr: 10,
} as const

export type DownloadLinkChannel = keyof typeof DOWNLOAD_LINK_TTL_MINUTES

export const DOWNLOAD_LINK_TTL_MS: Record<DownloadLinkChannel, number> = {
  sms: DOWNLOAD_LINK_TTL_MINUTES.sms * MS_PER_MINUTE,
  whatsapp: DOWNLOAD_LINK_TTL_MINUTES.whatsapp * MS_PER_MINUTE,
  qr: DOWNLOAD_LINK_TTL_MINUTES.qr * MS_PER_MINUTE,
}

export interface IssuedDownloadLink {
  token: string
  url: string
  expiresAt: string
  /** Vigencia relativa: el panel arma su cuenta regresiva con su propio reloj (inmune a relojes desfasados). */
  expiresInSeconds: number
}

function randomBase62(length: number): string {
  const bytes = randomBytes(length)
  return Array.from(bytes).map(b => BASE62_ALPHABET[b % BASE62_ALPHABET.length]).join('')
}

export function downloadLinkUrl(token: string): string {
  const apiUrl = process.env.API_URL ?? 'http://localhost:3000'
  return `${apiUrl}/dl/${token}`
}

/**
 * Emite un link de descarga de un solo uso para el pase. Invalida los links pendientes
 * anteriores: solo el último link enviado/mostrado al cliente funciona.
 */
export async function issueDownloadLink(
  repository: PassDownloadTokenRepository,
  pass: Pick<Pass, 'id' | 'token'>,
  channel: DownloadLinkChannel,
  now: Date = new Date(),
): Promise<IssuedDownloadLink> {
  await repository.invalidatePending(pass.id)

  const token = randomBase62(DOWNLOAD_TOKEN_LENGTH)
  const expiresAt = new Date(now.getTime() + DOWNLOAD_LINK_TTL_MS[channel]).toISOString()

  await repository.save({
    id: randomUUID(),
    passId: pass.id,
    passToken: pass.token,
    token,
    expiresAt,
    usedAt: null,
    createdAt: now.toISOString(),
  })

  return {
    token,
    url: downloadLinkUrl(token),
    expiresAt,
    expiresInSeconds: Math.round(DOWNLOAD_LINK_TTL_MS[channel] / MS_PER_SECOND),
  }
}
