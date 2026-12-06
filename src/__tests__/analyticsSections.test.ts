/**
 * Tests — secciones opcionales de la analítica y tablero personalizado por miembro.
 */
import { describe, it, expect, mock } from 'bun:test'
import { GetAnalyticsSectionsUseCase } from '../application/analytics/useCases/GetAnalyticsSectionsUseCase.js'
import { GetAnalyticsLayoutUseCase, SaveAnalyticsLayoutUseCase } from '../application/analytics/useCases/AnalyticsLayoutUseCases.js'
import { sanitizeAnalyticsLayout, DEFAULT_ANALYTICS_LAYOUT } from '../domain/analytics/sections/AnalyticsLayout.js'
import { chartBucketKeys, chartGranularity, customRange, previousRange, rangeDayKeys } from '../domain/analytics/AnalyticsRange.js'

const now = new Date(2026, 11, 6, 12)
const zeroTotals = { scans: 0, redemptions: 0, newPasses: 0, activeCustomers: 0, retentionRate: 0 }

function build({ member = true, walletOrg = 'org' } = {}) {
  const repo = {
    periodTotals: mock(async () => zeroTotals),
    scanSeries: mock(async (_s: unknown, range: { from: Date }) =>
      [{ key: range.from.getDate() === 30 ? 'cur' : 'prev', count: range.from.getDate() === 30 ? 3 : 1 }]),
    opportunities: mock(async () => ({})),
    funnel: mock(async () => ({ issued: 0, visited: 0, returning: 0, redeemed: 0 })),
    heatmap: mock(async () => ({ cells: [], total: 0 })),
    topCustomers: mock(async () => []),
    tiers: mock(async () => null),
  }
  const wallets = { findById: mock(async () => ({ id: 'w1', organizationId: walletOrg })) }
  const orgs = { isMember: mock(async () => member) }
  return { repo, useCase: new GetAnalyticsSectionsUseCase(repo as never, wallets as never, orgs as never) }
}

const range = customRange('2026-11-30', '2026-12-06', now)
const dto = { organizationId: 'org', adminId: 'a1', range, now }

describe('GetAnalyticsSectionsUseCase', () => {
  it('computes only the requested sections', async () => {
    const { repo, useCase } = build()
    const data = await useCase.run({ ...dto, sections: ['funnel', 'tiers'] })
    expect(Object.keys(data).sort()).toEqual(['funnel', 'tiers'])
    expect(repo.heatmap).not.toHaveBeenCalled()
    expect(repo.periodTotals).not.toHaveBeenCalled()
  })

  it('comparison uses the previous period of the same length, aligned bar by bar', async () => {
    const { repo, useCase } = build()
    const { comparison } = await useCase.run({ ...dto, sections: ['comparison'] })
    expect(comparison?.series).toEqual([{ key: 'cur', current: 3, previous: 1 }])
    const prev = repo.periodTotals.mock.calls[1][1] as { from: Date; to: Date }
    expect(rangeDayKeys(prev)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'])
  })

  it('rejects non-members and wallets of another organization', async () => {
    await expect(build({ member: false }).useCase.run({ ...dto, sections: ['funnel'] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(build({ walletOrg: 'other' }).useCase.run({ ...dto, walletId: 'w1', sections: ['funnel'] }))
      .rejects.toMatchObject({ code: 'WALLET_NOT_FOUND' })
  })
})

describe('chart granularity', () => {
  it('hour for one day, day up to ~3 months, week beyond', () => {
    const oneDay = customRange('2026-12-06', '2026-12-06', now)
    expect(chartGranularity(oneDay)).toBe('hour')
    expect(chartBucketKeys(oneDay, 'hour')).toHaveLength(24)
    expect(chartGranularity(range)).toBe('day')
    const year = customRange('2026-01-01', '2026-12-06', now)
    expect(chartGranularity(year)).toBe('week')
    expect(chartBucketKeys(year, 'week')[0]).toBe('2025-12-29') // lunes de la semana del 1 ene
    expect(rangeDayKeys(previousRange(oneDay))).toEqual(['2026-12-05'])
  })
})

describe('analytics layout', () => {
  it('defaults to the classic view and sanitizes stored data', () => {
    expect(sanitizeAnalyticsLayout(null)).toEqual(DEFAULT_ANALYTICS_LAYOUT)
    expect(sanitizeAnalyticsLayout({ widgets: ['funnel', 'funnel', 3, '<script>', 'heatmap'], compareWithPrevious: 'yes' }))
      .toEqual({ widgets: ['funnel', 'heatmap'], compareWithPrevious: false })
  })

  it('get returns the classic view when never customized; save persists per member', async () => {
    const store = { find: mock(async () => null), save: mock(async () => {}) }
    const orgs = { isMember: mock(async () => true) }
    expect(await new GetAnalyticsLayoutUseCase(store as never, orgs as never).run({ organizationId: 'org', adminId: 'a1' }))
      .toEqual(DEFAULT_ANALYTICS_LAYOUT)
    const saved = await new SaveAnalyticsLayoutUseCase(store as never, orgs as never)
      .run({ organizationId: 'org', adminId: 'a1', layout: { widgets: ['funnel'], compareWithPrevious: true } })
    expect(saved).toEqual({ widgets: ['funnel'], compareWithPrevious: true })
    expect(store.save).toHaveBeenCalledWith('org', 'a1', saved)
  })
})
