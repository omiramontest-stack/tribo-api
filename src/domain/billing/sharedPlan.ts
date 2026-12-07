/**
 * Plan compartido: un negocio paga ("pagador") y otros negocios del mismo dueño se
 * incluyen en su plan, hasta `maxOrganizations` (prueba 1, Base 2, Pro 5). Cada negocio
 * conserva los límites completos del plan (wallets, pases…); lo que se comparte es el pago.
 *
 * Bajar de plan no bloquea negocios existentes: solo impide agregar más (`overLimit`).
 */

/** Sin plan vigente solo se permite el negocio propio. */
export const DEFAULT_MAX_ORGANIZATIONS = 1

export interface PlanOrganization {
  id: string
  name: string
}

export interface SharedPlanSummary {
  payerOrganizationId: string
  payerName: string
  /** El negocio consultado es el que paga. */
  isPayer: boolean
  maxOrganizations: number
  used: number
  available: number
  /** Tiene más negocios de los que incluye su plan actual (p. ej. tras bajar de plan). */
  overLimit: boolean
  organizations: (PlanOrganization & { isPayer: boolean })[]
}

export function summarizeSharedPlan(input: {
  currentOrganizationId: string
  payerOrganizationId: string
  organizations: readonly PlanOrganization[]
  maxOrganizations: number | null
}): SharedPlanSummary {
  const max = input.maxOrganizations ?? DEFAULT_MAX_ORGANIZATIONS
  const used = input.organizations.length
  const payer = input.organizations.find(o => o.id === input.payerOrganizationId)
  return {
    payerOrganizationId: input.payerOrganizationId,
    payerName: payer?.name ?? '',
    isPayer: input.currentOrganizationId === input.payerOrganizationId,
    maxOrganizations: max,
    used,
    available: Math.max(0, max - used),
    overLimit: used > max,
    organizations: input.organizations.map(o => ({ ...o, isPayer: o.id === input.payerOrganizationId })),
  }
}

export type SharedPlanErrorCode = 'ONLY_OWNER_CAN_ADD_BUSINESS' | 'ORGANIZATION_LIMIT_REACHED'

export class SharedPlanError extends Error {
  constructor(readonly code: SharedPlanErrorCode, message: string) {
    super(message)
    this.name = 'SharedPlanError'
  }
}

/** Reglas para agregar un negocio al plan del pagador. */
export function assertCanAddOrganization(summary: SharedPlanSummary, requesterIsPayerOwner: boolean): void {
  if (!requesterIsPayerOwner) {
    throw new SharedPlanError('ONLY_OWNER_CAN_ADD_BUSINESS', 'Solo el dueño del negocio que paga el plan puede agregar negocios')
  }
  if (summary.available === 0) {
    const plural = summary.maxOrganizations === 1 ? 'negocio' : 'negocios'
    throw new SharedPlanError(
      'ORGANIZATION_LIMIT_REACHED',
      `Tu plan incluye ${summary.maxOrganizations} ${plural}. Sube de plan para agregar más.`,
    )
  }
}
