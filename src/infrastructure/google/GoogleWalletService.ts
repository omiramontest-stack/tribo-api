/// <reference types="node" />
import { GoogleAuth } from 'google-auth-library'
import { socialProfileUrl } from '../../domain/wallet/socialProfiles.js'
import jwt from 'jsonwebtoken'
import { logger } from '../logger/logger.js'
import { formatMoney } from '../../domain/wallet/formatMoney.js'
import { walletTerms } from '../../domain/wallet/walletTerms.js'
import type { Wallet } from '../../domain/wallet/entities/Wallet.js'
import type { Pass } from '../../domain/pass/entities/Pass.js'
import type { Geofence } from '../../domain/wallet/entities/Geofence.js'
import type { StampsData, MembershipData, PointsData, CashbackData, DaypassData, BundleData, GiftCardData, CouponData } from '../../domain/pass/entities/PassData.js'
import type { StampsRules, MembershipRules, PointsRules, CashbackRules, DaypassRules, BundleRules, GiftCardRules, CouponRules } from '../../domain/wallet/entities/WalletRules.js'
import { resolveWalletTheme } from '../../domain/wallet/entities/WalletTheme.js'
import type { BarcodeFormat } from '../../domain/wallet/entities/WalletTheme.js'
import type { PlatformBranding } from '../../domain/branding/PlatformBranding.js'

const GOOGLE_BARCODE_TYPE: Record<BarcodeFormat, string> = {
  qr: 'QR_CODE',
  pdf417: 'PDF_417',
  code128: 'CODE_128',
}

const ISSUER_ID = process.env.GOOGLE_WALLET_ISSUER_ID!
const API_URL = process.env.API_URL!
const BASE_URL = 'https://walletobjects.googleapis.com/walletobjects/v1'

/** Google Wallet soporta hasta 10 locations por clase. */
const GOOGLE_MAX_LOCATIONS = 10

let _credentials: ReturnType<typeof JSON.parse> | null = null
function getCredentials() {
  if (!_credentials) _credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON!)
  return _credentials
}

let _auth: GoogleAuth | null = null
function getAuth() {
  if (!_auth) {
    _auth = new GoogleAuth({
      credentials: getCredentials(),
      scopes: ['https://www.googleapis.com/auth/wallet_object.issuer'],
    })
  }
  return _auth
}

function sanitizeId(id: string) {
  return id.replace(/-/g, '_')
}

function buildClassId(walletId: string) {
  return `${ISSUER_ID}.wallet_${sanitizeId(walletId)}`
}

function buildObjectId(passToken: string) {
  return `${ISSUER_ID}.pass_${sanitizeId(passToken)}`
}

function buildGoogleLocations(geofences: Geofence[]) {
  return geofences.slice(0, GOOGLE_MAX_LOCATIONS).map(g => ({
    latitude: g.latitude,
    longitude: g.longitude,
  }))
}

function buildLoyaltyClass(wallet: Wallet, geofences: Geofence[] = []) {
  const classId = buildClassId(wallet.id)
  const rules = wallet.rules

  let rewardsTier = 'Programa de lealtad'
  if (rules.type === 'stamps') rewardsTier = (rules as StampsRules).reward
  else if (rules.type === 'points') rewardsTier = (rules as PointsRules).reward
  else if (rules.type === 'membership') rewardsTier = (rules as MembershipRules).level
  else if (rules.type === 'cashback') rewardsTier = `${(rules as CashbackRules).cashbackPercent}% Cashback`
  else if (rules.type === 'daypass') rewardsTier = (rules as DaypassRules).eventName
  else if (rules.type === 'bundle') rewardsTier = (rules as BundleRules).label
  else if (rules.type === 'giftcard') rewardsTier = `Gift Card ${(rules as GiftCardRules).currency}`
  else if (rules.type === 'coupon') rewardsTier = `${(rules as CouponRules).discount}${(rules as CouponRules).discountType === 'percent' ? '%' : ` ${(rules as CouponRules).currency ?? ''}`} descuento`

  const theme = resolveWalletTheme(wallet)

  const textModulesData: { header: string; body: string; id: string }[] = []
  textModulesData.push({ header: 'Términos y condiciones', body: walletTerms(wallet), id: 'business_rules' })

  // Datos de contacto del theme → enlaces del reverso de la tarjeta.
  const contactLinks = [
    theme.back.website ? { uri: theme.back.website, description: 'Sitio web', id: 'contact_website' } : null,
    theme.back.phone ? { uri: `tel:${theme.back.phone}`, description: 'Teléfono', id: 'contact_phone' } : null,
    theme.back.instagram ? { uri: socialProfileUrl('instagram', theme.back.instagram), description: 'Instagram', id: 'contact_instagram' } : null,
    theme.back.facebook ? { uri: socialProfileUrl('facebook', theme.back.facebook), description: 'Facebook', id: 'contact_facebook' } : null,
    theme.back.tiktok ? { uri: socialProfileUrl('tiktok', theme.back.tiktok), description: 'TikTok', id: 'contact_tiktok' } : null,
  ].filter((l): l is { uri: string; description: string; id: string } => l !== null)

  return {
    id: classId,
    issuerName: wallet.businessName,
    programName: wallet.businessName,
    programLogo: {
      sourceUri: { uri: wallet.logoUrl || `${API_URL}/logo-placeholder.png` },
      contentDescription: { defaultValue: { language: 'es', value: wallet.businessName } },
    },
    hexBackgroundColor: theme.colors.background,
    reviewStatus: 'UNDER_REVIEW',
    rewardsTier,
    rewardsTierLabel: wallet.description,
    linksModuleData: {
      uris: [
        { uri: `${API_URL}/w/`, description: 'Ver mi tarjeta', id: 'wallet_link' },
        ...contactLinks,
      ],
    },
    ...(textModulesData.length > 0 ? { textModulesData } : {}),
    ...(geofences.length > 0 ? { locations: buildGoogleLocations(geofences) } : {}),
  }
}

function buildLoyaltyObject(wallet: Wallet, pass: Pass, branding: PlatformBranding | null = null) {
  const objectId = buildObjectId(pass.token)
  const classId = buildClassId(wallet.id)
  const rules = wallet.rules
  const data = pass.data
  const theme = resolveWalletTheme(wallet)

  let points = { balance: { string: '0' }, label: 'Puntos' }
  let secondaryText = ''

  function fmtExpiry(expiresAt?: string | null): string {
    return expiresAt ? `Vence: ${new Date(expiresAt).toLocaleDateString('es-MX')}` : 'Sin vencimiento'
  }

  if (rules.type === 'stamps' && data.type === 'stamps') {
    const r = rules as StampsRules
    const d = data as StampsData
    points = { balance: { string: `${d.currentStamps} / ${r.totalStamps}` }, label: 'Sellos' }
    secondaryText = `Recompensa: ${r.reward} · ${fmtExpiry(d.expiresAt)}`
  } else if (rules.type === 'points' && data.type === 'points') {
    const r = rules as PointsRules
    const d = data as PointsData
    points = { balance: { string: String(d.currentPoints) }, label: r.pointsLabel }
    secondaryText = `Recompensa a los ${r.rewardThreshold} puntos · ${fmtExpiry(d.expiresAt)}`
  } else if (rules.type === 'membership' && data.type === 'membership') {
    const r = rules as MembershipRules
    const d = data as MembershipData
    points = { balance: { string: r.level }, label: 'Nivel' }
    secondaryText = fmtExpiry(d.expiresAt)
  } else if (rules.type === 'cashback' && data.type === 'cashback') {
    const r = rules as CashbackRules
    const d = data as CashbackData
    points = { balance: { string: formatMoney(d.balance, r.currency) }, label: 'Saldo cashback' }
    secondaryText = `Cashback: ${r.cashbackPercent}% por compra · ${fmtExpiry(d.expiresAt)}`
  } else if (rules.type === 'daypass' && data.type === 'daypass') {
    const r = rules as DaypassRules
    const _d = data as DaypassData
    points = { balance: { string: new Date(r.eventDate).toLocaleDateString('es-MX') }, label: 'Fecha' }
    secondaryText = `Lugar: ${r.venue}`
  } else if (rules.type === 'bundle' && data.type === 'bundle') {
    const r = rules as BundleRules
    const d = data as BundleData
    points = { balance: { string: `${d.remainingUses} / ${r.totalUses}` }, label: r.label }
    secondaryText = `Usos restantes: ${d.remainingUses} · ${fmtExpiry(d.expiresAt)}`
  } else if (rules.type === 'giftcard' && data.type === 'giftcard') {
    const r = rules as GiftCardRules
    const d = data as GiftCardData
    points = { balance: { string: formatMoney(d.currentBalance, r.currency) }, label: 'Saldo disponible' }
    secondaryText = fmtExpiry(d.expiresAt)
  } else if (rules.type === 'coupon' && data.type === 'coupon') {
    const r = rules as CouponRules
    const d = data as CouponData
    const discountLabel = r.discountType === 'percent' ? `${r.discount}%` : `${r.currency ?? ''} ${r.discount}`
    points = { balance: { string: discountLabel }, label: 'Descuento' }
    secondaryText = d.used ? 'Cupón usado' : fmtExpiry(d.expiresAt)
  }

  const stampHeroImage = wallet.rules.type === 'stamps'
    ? {
        heroImage: {
          sourceUri: {
            uri: `${API_URL}/passes/${pass.token}/stamp-strip?v=${(pass.data as StampsData).currentStamps}`,
          },
          contentDescription: { defaultValue: { language: 'es', value: 'Sellos acumulados' } },
        },
      }
    : {}

  return {
    id: objectId,
    classId,
    state: 'ACTIVE',
    accountId: pass.token,
    accountName: `${pass.firstName} ${pass.lastName}`,
    loyaltyPoints: points,
    textModulesData: [
      { header: 'Info', body: secondaryText, id: 'info' },
    ],
    barcode: {
      type: GOOGLE_BARCODE_TYPE[theme.barcode.format],
      value: `${API_URL}/w/${pass.token}`,
      ...(theme.barcode.altText ? { alternateText: theme.barcode.altText } : {}),
    },
    hexBackgroundColor: theme.colors.background,
    // Sello de plataforma (gateado por plan) como enlace del pase.
    ...(branding
      ? { linksModuleData: { uris: [{ uri: branding.url, description: branding.label, id: 'tribowallet' }] } }
      : {}),
    ...stampHeroImage,
  }
}

async function ensureClassExists(wallet: Wallet, geofences: Geofence[] = []): Promise<void> {
  const auth = getAuth()
  const client = await auth.getClient()
  const classId = buildClassId(wallet.id)
  const classBody = buildLoyaltyClass(wallet, geofences)

  logger.debug({ classId }, '[GoogleWallet] ensureClassExists')

  let classExists = false

  try {
    const getRes = await client.request({ url: `${BASE_URL}/loyaltyClass/${classId}`, method: 'GET' })
    classExists = !!getRes.data
    logger.debug({ classId, classExists }, '[GoogleWallet] GET loyaltyClass OK')
  } catch (e) {
    const status = (e as { response?: { status?: number } }).response?.status ?? 500
    const body = (e as { response?: { data?: unknown } }).response?.data
    logger.error({ classId, status, body }, '[GoogleWallet] GET loyaltyClass error')
    if (status !== 404) throw new Error(`Google Wallet API error ${status}: ${JSON.stringify(body)}`)
  }

  if (!classExists) {
    logger.debug({ classId }, '[GoogleWallet] class not found, creating')
    try {
      await client.request({ url: `${BASE_URL}/loyaltyClass`, method: 'POST', data: classBody })
      logger.debug({ classId }, '[GoogleWallet] class created OK')
    } catch (e) {
      const body = (e as { response?: { data?: unknown } }).response?.data
      logger.error({ classId, body }, '[GoogleWallet] POST loyaltyClass error')
      throw e
    }
  } else {
    logger.debug({ classId }, '[GoogleWallet] class exists, updating')
    try {
      await client.request({ url: `${BASE_URL}/loyaltyClass/${classId}`, method: 'PUT', data: classBody })
      logger.debug({ classId }, '[GoogleWallet] class updated OK')
    } catch (e) {
      const body = (e as { response?: { data?: unknown } }).response?.data
      logger.error({ classId, body }, '[GoogleWallet] PUT loyaltyClass error')
      throw e
    }
  }
}

/** Actualiza solo las locations del LoyaltyClass sin tocar los objetos individuales.
 *  Llamar cuando cambian las geofences de un wallet. */
export async function updateGoogleWalletClass(wallet: Wallet, geofences: Geofence[]): Promise<void> {
  await ensureClassExists(wallet, geofences).catch(e => {
    logger.error({ walletId: wallet.id, err: (e as Error).message }, '[GoogleWallet] updateGoogleWalletClass error')
  })
}

export async function generateGoogleWalletUrl(wallet: Wallet, pass: Pass, geofences: Geofence[] = [], branding: PlatformBranding | null = null): Promise<string> {
  logger.debug({ walletId: wallet.id, passToken: pass.token, issuerId: ISSUER_ID }, '[GoogleWallet] generateGoogleWalletUrl')

  await ensureClassExists(wallet, geofences)

  const credentials = getCredentials()
  const loyaltyObject = buildLoyaltyObject(wallet, pass, branding)

  logger.debug({ objectId: loyaltyObject.id, classId: loyaltyObject.classId }, '[GoogleWallet] loyaltyObject')

  const payload = {
    iss: credentials.client_email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    payload: { loyaltyObjects: [loyaltyObject] },
  }

  const token = jwt.sign(payload, credentials.private_key, { algorithm: 'RS256' })
  const url = `https://pay.google.com/gp/v/save/${token}`
  logger.debug({ iss: credentials.client_email }, '[GoogleWallet] URL generated OK')
  return url
}

export async function updateGoogleWalletObject(wallet: Wallet, pass: Pass, branding: PlatformBranding | null = null): Promise<void> {
  const auth = getAuth()
  const client = await auth.getClient()
  const objectId = buildObjectId(pass.token)

  logger.debug({ objectId }, '[GoogleWallet] updateGoogleWalletObject')

  await client.request({
    url: `${BASE_URL}/loyaltyObject/${objectId}`,
    method: 'PUT',
    data: buildLoyaltyObject(wallet, pass, branding),
  }).catch(e => {
    logger.error({ objectId, err: (e as Error).message }, '[GoogleWallet] updateGoogleWalletObject error')
    return null
  })
}

/** Estado de Google Wallet para un pase que ya no es válido (va a "Pases vencidos"). */
const GOOGLE_VOIDED_STATE = 'EXPIRED'

/** Anula el pase en Google Wallet sin tocar el resto del objeto. No lanza: registra el error. */
export async function voidGoogleWalletObject(passToken: string): Promise<void> {
  const auth = getAuth()
  const client = await auth.getClient()
  const objectId = buildObjectId(passToken)

  await client.request({
    url: `${BASE_URL}/loyaltyObject/${objectId}`,
    method: 'PATCH',
    data: { state: GOOGLE_VOIDED_STATE },
  }).catch(e => {
    logger.error({ objectId, err: (e as Error).message }, '[GoogleWallet] voidGoogleWalletObject error')
    return null
  })
}
