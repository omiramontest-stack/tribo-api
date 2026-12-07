/**
 * Tests — guía "Primeros pasos" calculada con datos reales.
 */
import { describe, it, expect, mock } from 'bun:test'
import { computeOnboardingProgress, ONBOARDING_STEP_IDS, type OnboardingFacts } from '../domain/onboarding/OnboardingProgress.js'
import { GetOnboardingProgressUseCase } from '../application/onboarding/useCases/GetOnboardingProgressUseCase.js'

const empty: OnboardingFacts = { wallets: 0, passes: 0, sharedLinks: 0, scans: 0, geofences: 0, campaigns: 0, members: 1, firstWalletId: null }

describe('computeOnboardingProgress', () => {
  it('a brand-new organization has nothing done (the owner alone is not a team)', () => {
    const p = computeOnboardingProgress(empty)
    expect(p.completed).toBe(0)
    expect(p.total).toBe(ONBOARDING_STEP_IDS.length)
    expect(Object.values(p.steps).every(done => !done)).toBe(true)
  })

  it('marks each step from real data', () => {
    const p = computeOnboardingProgress({ ...empty, wallets: 1, passes: 3, scans: 2, members: 2, firstWalletId: 'w1' })
    expect(p.steps).toMatchObject({ createWallet: true, issuePass: true, firstScan: true, inviteTeam: true, sharePass: false })
    expect(p.completed).toBe(4)
    expect(p.firstWalletId).toBe('w1')
  })
})

describe('GetOnboardingProgressUseCase', () => {
  it('only members can read it', async () => {
    const repo = { facts: mock(async () => empty) }
    const orgs = { isMember: mock(async () => false) }
    await expect(new GetOnboardingProgressUseCase(repo as never, orgs as never).run({ organizationId: 'o', adminId: 'a' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})
