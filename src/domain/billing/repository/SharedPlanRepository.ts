import type { Organization } from '../../organization/entities/Organization.js'
import type { PlanOrganization } from '../sharedPlan.js'

export interface CreateIncludedOrganizationParams {
  organizationId: string
  payerOrganizationId: string
  memberId: string
  adminId: string
  name: string
  logoUrl: string | null
  industry: string | null
  country: string | null
  phone: string | null
}

export interface SharedPlanRepository {
  /** Negocio que paga el plan de `organizationId` (él mismo si paga el suyo); `null` si no existe. */
  findPayerOrganizationId(organizationId: string): Promise<string | null>
  /** Negocios activos cubiertos por el plan del pagador (el pagador primero). */
  findPlanOrganizations(payerOrganizationId: string): Promise<PlanOrganization[]>
  /** Crea un negocio incluido en el plan del pagador, con su dueño, sin suscripción propia. */
  createIncludedOrganization(params: CreateIncludedOrganizationParams): Promise<Organization>
}
