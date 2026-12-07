import type { Wallet } from '../../../domain/wallet/entities/Wallet.js'
import { GEOFENCE_MAX_RADIUS_METERS, GEOFENCE_MIN_RADIUS_METERS } from '../../../domain/wallet/entities/Geofence.js'
import type { Pass } from '../../../domain/pass/entities/Pass.js'
import type { Geofence } from '../../../domain/wallet/entities/Geofence.js'
import type { RecentTransaction } from '../utils/passFieldUtils.js'
import { hexToRgb } from '../utils/colorUtils.js'
import { resolveWalletTheme } from '../../../domain/wallet/entities/WalletTheme.js'
import type { BarcodeFormat } from '../../../domain/wallet/entities/WalletTheme.js'

const APPLE_BARCODE_FORMAT: Record<BarcodeFormat, string> = {
  qr: 'PKBarcodeFormatQR',
  pdf417: 'PKBarcodeFormatPDF417',
  code128: 'PKBarcodeFormatCode128',
}

export type BasePassJson = ReturnType<typeof buildBasePassJson>

const API_URL = process.env.API_URL!
const PASS_TYPE_ID = process.env.APPLE_PASS_TYPE_ID!
const TEAM_ID = process.env.APPLE_TEAM_ID!

/** Apple Wallet soporta hasta 10 locations por pase. */
const APPLE_MAX_LOCATIONS = 10

export function buildBasePassJson(wallet: Wallet, pass: Pass, geofences: Geofence[] = []) {
  const activeGeofences = geofences.filter(g => g.isActive).slice(0, APPLE_MAX_LOCATIONS)

  const locations = activeGeofences.map(g => ({
    latitude: g.latitude,
    longitude: g.longitude,
    relevantText: g.message,
  }))
  const maxDistance = locationMaxDistance(activeGeofences)

  // Theme resuelto: sin overrides equivale a fondo = primaryColor y texto/label
  // blanco (comportamiento histórico). El negocio puede sobreescribir cada color.
  const theme = resolveWalletTheme(wallet)

  return {
    formatVersion: 1,
    passTypeIdentifier: PASS_TYPE_ID,
    serialNumber: pass.token,
    teamIdentifier: TEAM_ID,
    organizationName: wallet.businessName,
    description: wallet.description || wallet.businessName,
    backgroundColor: hexToRgb(theme.colors.background),
    foregroundColor: hexToRgb(theme.colors.foreground),
    labelColor: hexToRgb(theme.colors.label),
    webServiceURL: `${API_URL}/`,
    authenticationToken: pass.authToken,
    barcodes: [
      {
        message: `${API_URL}/w/${pass.token}`,
        format: APPLE_BARCODE_FORMAT[theme.barcode.format],
        messageEncoding: 'iso-8859-1',
        ...(theme.barcode.altText ? { altText: theme.barcode.altText } : {}),
      },
    ],
    ...(locations.length > 0 && { locations }),
    ...(maxDistance !== null && { maxDistance }),
  }
}

/**
 * `maxDistance` de Apple Wallet: distancia máxima (m) a una location para mostrar la
 * notificación. Apple usa el menor entre este valor y su distancia por defecto, así que
 * así se garantiza que solo aparezca dentro del establecimiento. Es uno por pase: se toma
 * el radio más amplio de las ubicaciones activas, sin pasar del máximo permitido.
 */
export function locationMaxDistance(activeGeofences: Pick<Geofence, 'radiusMeters'>[]): number | null {
  if (!activeGeofences.length) return null
  const widest = Math.max(...activeGeofences.map(g => g.radiusMeters))
  return Math.min(GEOFENCE_MAX_RADIUS_METERS, Math.max(GEOFENCE_MIN_RADIUS_METERS, widest))
}

export interface PassBuilder {
  buildJson(wallet: Wallet, pass: Pass, txs: RecentTransaction[], geofences?: Geofence[]): object
  buildAssets(wallet: Wallet, pass: Pass): Promise<Record<string, Buffer>>
}
