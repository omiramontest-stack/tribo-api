import type { PassDownloadToken } from './entities/PassDownloadToken.js'

/**
 * Estado de un link de descarga (`/dl/:token`) visto desde el panel.
 *
 *  - pending:    vigente, el cliente aún no descarga el pase.
 *  - downloaded: el cliente descargó el pase (Apple/Google canjearon el token).
 *  - replaced:   se generó un link más reciente para el mismo pase (este quedó invalidado).
 *  - expired:    venció sin usarse.
 *
 * `invalidatePending` marca los links anteriores con `usedAt`, así que "usado" no basta
 * para saber si el cliente descargó: si existe un link más nuevo, este fue reemplazado.
 */
export type DownloadLinkStatus = 'pending' | 'downloaded' | 'replaced' | 'expired'

export function resolveDownloadLinkStatus(
  link: Pick<PassDownloadToken, 'id' | 'expiresAt' | 'usedAt'>,
  latestLinkId: string | null,
  now: Date = new Date(),
): DownloadLinkStatus {
  if (latestLinkId && latestLinkId !== link.id) return 'replaced'
  if (link.usedAt) return 'downloaded'
  if (new Date(link.expiresAt) <= now) return 'expired'
  return 'pending'
}
