import { socialProfileUrl, type SocialNetwork } from '../../../domain/wallet/socialProfiles.js'
import { walletTerms, type WalletTermsSource } from '../../../domain/wallet/walletTerms.js'
export type RecentTransaction = { label: string; value: string }

export type PassField = {
  key: string
  label: string
  value: string
  textAlignment?: 'PKTextAlignmentLeft' | 'PKTextAlignmentCenter' | 'PKTextAlignmentRight' | 'PKTextAlignmentNatural'
  changeMessage?: string
}

export function txBackFields(txs: RecentTransaction[]): PassField[] {
  return txs.map((tx, i) => ({ key: `tx_${i}`, label: tx.label, value: tx.value }))
}

/** Devuelve un backField con el último mensaje de campaña, o array vacío si no hay. */
export function campaignMessageBackField(passData: Record<string, unknown>): PassField[] {
  const msg = passData.lastMessage as string | undefined
  if (!msg) return []
  return [{ key: 'campaign_msg', label: 'Último mensaje', value: msg, changeMessage: '%@' }]
}

/** Términos y condiciones del reverso: siempre presentes (los del negocio o los estándar). */
export function termsBackField(wallet: WalletTermsSource): PassField[] {
  return [{ key: 'business_rules', label: 'Términos y condiciones', value: walletTerms(wallet) }]
}

/**
 * Datos de contacto y redes del theme como backFields. Las redes se muestran como URL
 * completa para que Apple Wallet las convierta en enlaces tocables.
 */
export function themeBackFields(back: {
  website: string | null
  phone: string | null
  address: string | null
  instagram: string | null
  facebook?: string | null
  tiktok?: string | null
}): PassField[] {
  const social = (network: SocialNetwork, handle: string | null | undefined) =>
    handle ? socialProfileUrl(network, handle) : null
  const entries: [string, string, string | null][] = [
    ['contact_website', 'Sitio web', back.website],
    ['contact_phone', 'Teléfono', back.phone],
    ['contact_address', 'Dirección', back.address],
    ['contact_instagram', 'Instagram', social('instagram', back.instagram)],
    ['contact_facebook', 'Facebook', social('facebook', back.facebook)],
    ['contact_tiktok', 'TikTok', social('tiktok', back.tiktok)],
  ]
  return entries
    .filter((e): e is [string, string, string] => !!e[2]?.trim())
    .map(([key, label, value]) => ({ key, label, value }))
}

export { formatMoney as formatCurrency } from '../../../domain/wallet/formatMoney.js'

export function formatDate(isoDate: string, locale = 'es-MX'): string {
  return new Date(isoDate).toLocaleDateString(locale)
}

export function formatLongDate(isoDate: string, locale = 'es-MX'): string {
  return new Date(isoDate).toLocaleDateString(locale, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

export function fullName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`
}
