/**
 * Uso del plan. Las wallets son un cupo COMPARTIDO entre todos los negocios del plan:
 * con Pro (3 negocios, N wallets) se pueden repartir como se quiera, pero entre todos
 * no pasan de N. Archivar un negocio libera sus wallets del cupo.
 *
 * Bajar de plan no borra nada: si ya hay más wallets que el nuevo cupo, las existentes
 * siguen funcionando y solo se bloquea crear más (`overLimit`).
 */

export interface OrganizationWalletCount {
  organizationId: string
  name: string
  wallets: number
}

export interface WalletUsage {
  used: number
  /** Cupo del plan; 0 sin plan vigente. */
  max: number
  available: number
  overLimit: boolean
  /** Reparto por negocio, en el orden del plan (el que paga primero). */
  byOrganization: OrganizationWalletCount[]
}

export function summarizeWalletUsage(maxWallets: number | null, byOrganization: readonly OrganizationWalletCount[]): WalletUsage {
  const max = maxWallets ?? 0
  const used = byOrganization.reduce((total, org) => total + org.wallets, 0)
  return {
    used,
    max,
    available: Math.max(0, max - used),
    overLimit: used > max,
    byOrganization: [...byOrganization],
  }
}

export class PlanLimitError extends Error {
  constructor(readonly code: 'WALLET_LIMIT_REACHED', message: string) {
    super(message)
    this.name = 'PlanLimitError'
  }
}

/** Se puede crear una wallet si queda cupo en el plan (contando todos sus negocios). */
export function assertCanCreateWallet(usage: WalletUsage, sharedAcrossBusinesses: boolean): void {
  if (usage.available > 0) return
  const plural = usage.max === 1 ? 'wallet' : 'wallets'
  const scope = sharedAcrossBusinesses ? ` entre todos tus negocios (usas ${usage.used})` : ''
  throw new PlanLimitError(
    'WALLET_LIMIT_REACHED',
    `Tu plan incluye ${usage.max} ${plural}${scope}. Sube de plan o elimina una wallet para crear otra.`,
  )
}
