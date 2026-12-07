import type { PrismaClient } from '@prisma/client'
import { PassEventType } from '@prisma/client'
import type { OnboardingRepository } from '../../domain/onboarding/OnboardingRepository.js'
import type { OnboardingFacts } from '../../domain/onboarding/OnboardingProgress.js'
import { SCAN_EVENT_TYPES } from '../../domain/analytics/eventGroups.js'

const SCAN_TYPES = [...SCAN_EVENT_TYPES] as PassEventType[]

/** Conteos baratos (índices por organización) para la guía de primeros pasos. */
export class OnboardingPrismaRepository implements OnboardingRepository {
  constructor(private readonly _db: PrismaClient) {}

  async facts(organizationId: string): Promise<OnboardingFacts> {
    const activeWallet = { organizationId, deletedAt: null }
    const [wallets, firstWallet, passes, sharedLinks, scans, geofences, campaigns, members] = await Promise.all([
      this._db.wallet.count({ where: activeWallet }),
      this._db.wallet.findFirst({ where: activeWallet, orderBy: { createdAt: 'asc' }, select: { id: true } }),
      this._db.pass.count({ where: { wallet: activeWallet, deletedAt: null } }),
      this._db.passEvent.count({ where: { organizationId, type: PassEventType.link_sent } }),
      this._db.passEvent.count({ where: { organizationId, type: { in: SCAN_TYPES } } }),
      this._db.geofence.count({ where: { wallet: activeWallet } }),
      this._db.campaign.count({ where: { organizationId } }),
      this._db.organizationMember.count({ where: { organizationId, deletedAt: null } }),
    ])
    return { wallets, passes, sharedLinks, scans, geofences, campaigns, members, firstWalletId: firstWallet?.id ?? null }
  }
}
