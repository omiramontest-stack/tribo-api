/**
 * Redes sociales del reverso del pase. Se guarda el usuario (p. ej. "cafeluna"); el
 * enlace se arma al mostrarlo. Si el negocio pegó una URL completa, se respeta.
 */
export const SOCIAL_PROFILE_BASE_URLS = {
  instagram: 'https://instagram.com/',
  facebook: 'https://facebook.com/',
  tiktok: 'https://www.tiktok.com/@',
} as const

export type SocialNetwork = keyof typeof SOCIAL_PROFILE_BASE_URLS

export const MAX_SOCIAL_HANDLE_LENGTH = 100

const URL_PATTERN = /^https?:\/\//i
const LEADING_AT = /^@+/

/** "@cafeluna", " cafeluna " → "cafeluna"; una URL se deja tal cual. Vacío → `null`. */
export function normalizeSocialHandle(raw: string | null | undefined): string | null {
  const value = raw?.trim()
  if (!value) return null
  return URL_PATTERN.test(value) ? value : value.replace(LEADING_AT, '')
}

export function socialProfileUrl(network: SocialNetwork, handleOrUrl: string): string {
  const value = normalizeSocialHandle(handleOrUrl) ?? ''
  return URL_PATTERN.test(value) ? value : `${SOCIAL_PROFILE_BASE_URLS[network]}${value}`
}
