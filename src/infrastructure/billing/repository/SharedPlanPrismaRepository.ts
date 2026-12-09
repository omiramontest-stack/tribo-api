import type { PrismaClient } from '@prisma/client'
import type { CreateIncludedOrganizationParams, SharedPlanRepository } from '../../../domain/billing/repository/SharedPlanRepository.js'
import type { PlanOrganization } from '../../../domain/billing/sharedPlan.js'
import type { OrganizationWalletCount } from '../../../domain/billing/planUsage.js'
import type { Organization } from '../../../domain/organization/entities/Organization.js'
import { toOrganization } from '../../organization/repository/OrganizationPrismaRepository.js'

export class SharedPlanPrismaRepository implements SharedPlanRepository {
  constructor(private readonly _db: PrismaClient) {}

  async findPayerOrganizationId(organizationId: string): Promise<string | null> {
    const row = await this._db.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, billingOrganizationId: true },
    })
    return row ? row.billingOrganizationId ?? row.id : null
  }

  async findPlanOrganizations(payerOrganizationId: string): Promise<PlanOrganization[]> {
    const rows = await this._db.organization.findMany({
      where: {
        deletedAt: null,
        OR: [{ id: payerOrganizationId }, { billingOrganizationId: payerOrganizationId }],
      },
      select: { id: true, name: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
    // El pagador primero; el resto en orden de alta.
    return [...rows]
      .sort((a, b) => Number(b.id === payerOrganizationId) - Number(a.id === payerOrganizationId))
      .map(({ id, name }) => ({ id, name }))
  }

  async countWalletsByOrganization(payerOrganizationId: string): Promise<OrganizationWalletCount[]> {
    const organizations = await this.findPlanOrganizations(payerOrganizationId)
    const counts = await this._db.wallet.groupBy({
      by: ['organizationId'],
      where: { deletedAt: null, organizationId: { in: organizations.map(o => o.id) } },
      _count: { _all: true },
    })
    const byOrganization = new Map(counts.map(c => [c.organizationId, c._count._all]))
    return organizations.map(o => ({ organizationId: o.id, name: o.name, wallets: byOrganization.get(o.id) ?? 0 }))
  }

  async createIncludedOrganization(p: CreateIncludedOrganizationParams): Promise<Organization> {
    const [orgRow] = await this._db.$transaction([
      this._db.organization.create({
        data: {
          id: p.organizationId,
          name: p.name,
          logoUrl: p.logoUrl,
          industry: p.industry,
          country: p.country,
          phone: p.phone,
          billingOrganizationId: p.payerOrganizationId,
        },
      }),
      this._db.organizationMember.create({
        data: { id: p.memberId, organizationId: p.organizationId, adminId: p.adminId, role: 'owner' },
      }),
    ])
    return toOrganization(orgRow)
  }
}
