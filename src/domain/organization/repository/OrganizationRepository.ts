import type { Organization } from '../entities/Organization.js'
import type { OrganizationMember, MemberRole } from '../entities/OrganizationMember.js'

export interface CreateOrgWithMemberAndSubscriptionParams {
  orgId: string
  name: string
  logoUrl: string | null
  industry: string | null
  country: string | null
  phone: string | null
  memberId: string
  adminId: string
  subscriptionId: string
  planId: string
  trialEndsAt: Date
  now: Date
}

export interface OrganizationMembership {
  organization: Organization
  role: MemberRole
}

export interface OrganizationRepository {
  save(org: Organization): Promise<Organization>
  update(id: string, data: { name?: string; industry?: string | null; country?: string | null; phone?: string | null; logoUrl?: string | null; whatsappMessageTemplate?: string | null }): Promise<Organization>
  findById(id: string): Promise<Organization | null>
  findByAdminId(adminId: string): Promise<Organization[]>
  /** Negocios del usuario con su rol en cada uno (en orden de alta). */
  findMembershipsByAdminId(adminId: string): Promise<OrganizationMembership[]>
  addMember(member: OrganizationMember): Promise<OrganizationMember>
  findMembers(organizationId: string): Promise<OrganizationMember[]>
  findMemberById(memberId: string): Promise<OrganizationMember | null>
  /** Miembro de un negocio activo (en uno archivado no hay miembros hasta restaurarlo). */
  isMember(adminId: string, organizationId: string): Promise<boolean>
  /** Rol en un negocio activo; `null` si no es miembro o el negocio está archivado. */
  getMemberRole(adminId: string, organizationId: string): Promise<MemberRole | null>
  isEmailAlreadyMember(email: string, organizationId: string): Promise<boolean>
  updateMemberRole(memberId: string, role: MemberRole): Promise<OrganizationMember>
  removeMember(memberId: string): Promise<void>
  /** Crea organización + miembro owner + suscripción trial de forma atómica. */
  createWithMemberAndSubscription(params: CreateOrgWithMemberAndSubscriptionParams): Promise<Organization>
}
