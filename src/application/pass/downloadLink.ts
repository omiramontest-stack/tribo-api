import { randomBytes, randomUUID } from 'crypto'
import type { Pass } from '../../domain/pass/entities/Pass.js'
import type { PassDownloadTokenRepository } from '../../domain/pass/repository/PassDownloadTokenRepository.js'

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** Vigencia de los links de descarga según el canal. */
export const DOWNLOAD_LINK_TTL_MS = {
  sms: 5 * 60 * 1000,
  whatsapp: 10 * 60 * 1000,
  qr: 10 * 60 * 1000,
} as const

export type DownloadLinkChannel = keyof typeof DOWNLOAD_LINK_TTL_MS

export interface IssuedDownloadLink {
  token: string
  url: string
  expiresAt: string
  /** Vigencia relativa: el panel arma su cuenta regresiva con su propio reloj (inmune a relojes desfasados). */
  expiresInSeconds: number
}

function randomBase62(length: number): string {
  const bytes = randomBytes(length)
  return Array.from(bytes).map(b => CHARS[b % 62]).join('')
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

  const token = randomBase62(8)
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
    expiresInSeconds: Math.round(DOWNLOAD_LINK_TTL_MS[channel] / 1000),
  }
}
