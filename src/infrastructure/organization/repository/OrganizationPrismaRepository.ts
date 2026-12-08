import type { PrismaClient } from '@prisma/client'
import type { OrganizationRepository, OrganizationMembership, CreateOrgWithMemberAndSubscriptionParams } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { Organization } from '../../../domain/organization/entities/Organization.js'
import type { OrganizationMember, MemberRole } from '../../../domain/organization/entities/OrganizationMember.js'

export class OrganizationPrismaRepository implements OrganizationRepository {
  constructor(private readonly _db: PrismaClient) {}

  async save(org: Organization): Promise<Organization> {
    const row = await this._db.organization.create({
      data: {
        id: org.id,
        name: org.name,
        logoUrl: org.logoUrl,
        industry: org.industry,
        country: org.country,
        phone: org.phone,
      },
    })
    return this._toOrg(row)
  }

  async findById(id: string): Promise<Organization | null> {
    const row = await this._db.organization.findUnique({ where: { id } })
    return row ? this._toOrg(row) : null
  }

  async findByAdminId(adminId: string): Promise<Organization[]> {
    const memberships = await this._db.organizationMember.findMany({
      where: { adminId, deletedAt: null, organization: { deletedAt: null } },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    })
    return memberships.map(m => this._toOrg(m.organization))
  }

  async findMembershipsByAdminId(adminId: string): Promise<OrganizationMembership[]> {
    const memberships = await this._db.organizationMember.findMany({
      where: { adminId, deletedAt: null, organization: { deletedAt: null } },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    })
    return memberships.map(m => ({ organization: this._toOrg(m.organization), role: m.role as MemberRole }))
  }

  async addMember(member: OrganizationMember): Promise<OrganizationMember> {
    const row = await this._db.organizationMember.create({
      data: {
        id: member.id,
        organizationId: member.organizationId,
        adminId: member.adminId,
        role: member.role,
      },
      include: { admin: { select: { email: true } } },
    })
    return this._toMember({ ...row, email: row.admin.email })
  }

  async findMembers(organizationId: string): Promise<OrganizationMember[]> {
    const rows = await this._db.organizationMember.findMany({
      where: { organizationId, deletedAt: null },
      include: { admin: { select: { email: true } } },
      orderBy: { createdAt: 'asc' },
    })
    return rows.map(r => this._toMember({ ...r, email: r.admin.email }))
  }

  /** Solo negocios activos: en uno archivado nadie es miembro hasta que se restaure. */
  async isMember(adminId: string, organizationId: string): Promise<boolean> {
    return (await this.getMemberRole(adminId, organizationId)) !== null
  }

  async getMemberRole(adminId: string, organizationId: string): Promise<MemberRole | null> {
    const row = await this._db.organizationMember.findFirst({
      where: { organizationId, adminId, deletedAt: null, organization: { deletedAt: null } },
      select: { role: true },
    })
    return row ? (row.role as MemberRole) : null
  }

  async isEmailAlreadyMember(email: string, organizationId: string): Promise<boolean> {
    const row = await this._db.organizationMember.findFirst({
      where: { organizationId, admin: { email } },
    })
    return row !== null
  }

  async update(id: string, data: { name?: string; industry?: string | null; country?: string | null; phone?: string | null; logoUrl?: string | null; whatsappMessageTemplate?: string | null }): Promise<Organization> {
    const row = await this._db.organization.update({ where: { id }, data })
    return this._toOrg(row)
  }

  async findMemberById(memberId: string): Promise<OrganizationMember | null> {
    const row = await this._db.organizationMember.findUnique({
      where: { id: memberId },
      include: { admin: { select: { email: true } } },
    })
    if (!row) return null
    return this._toMember({ ...row, email: row.admin.email })
  }

  async updateMemberRole(memberId: string, role: MemberRole): Promise<OrganizationMember> {
    const row = await this._db.organizationMember.update({
      where: { id: memberId },
      data: { role },
      include: { admin: { select: { email: true } } },
    })
    return this._toMember({ ...row, email: row.admin.email })
  }

  async removeMember(memberId: string): Promise<void> {
    await this._db.organizationMember.delete({ where: { id: memberId } })
  }

  async createWithMemberAndSubscription(p: CreateOrgWithMemberAndSubscriptionParams): Promise<Organization> {
    const [orgRow] = await this._db.$transaction([
      this._db.organization.create({
        data: {
          id: p.orgId,
          name: p.name,
          logoUrl: p.logoUrl,
          industry: p.industry,
          country: p.country,
          phone: p.phone,
        },
      }),
      this._db.organizationMember.create({
        data: {
          id: p.memberId,
          organizationId: p.orgId,
          adminId: p.adminId,
          role: 'owner',
        },
      }),
      this._db.subscription.create({
        data: {
          id: p.subscriptionId,
          organizationId: p.orgId,
          planId: p.planId,
          status: 'trialing',
          trialEndsAt: p.trialEndsAt,
          currentPeriodStart: p.now,
          currentPeriodEnd: p.trialEndsAt,
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          stripePriceId: null,
          cancelledAt: null,
        },
      }),
    ])
    return this._toOrg(orgRow)
  }

  private _toOrg(row: OrganizationRow): Organization {
    return toOrganization(row)
  }

  private _toMember(row: {
    id: string
    organizationId: string
    adminId: string
    role: string
    email: string
    createdAt: Date
  }): OrganizationMember {
    return {
      id: row.id,
      organizationId: row.organizationId,
      adminId: row.adminId,
      role: row.role as MemberRole,
      email: row.email,
      createdAt: row.createdAt.toISOString(),
    }
  }
}

export interface OrganizationRow {
  id: string
  name: string
  logoUrl: string | null
  industry: string | null
  country: string | null
  phone: string | null
  whatsappMessageTemplate?: string | null
  billingOrganizationId?: string | null
  createdAt: Date
}

export function toOrganization(row: OrganizationRow): Organization {
  return {
    id: row.id,
    name: row.name,
    logoUrl: row.logoUrl,
    industry: row.industry,
    country: row.country,
    phone: row.phone,
    whatsappMessageTemplate: row.whatsappMessageTemplate ?? null,
    billingOrganizationId: row.billingOrganizationId ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}
