import { Prisma } from '@prisma/client'
import type { PrismaClient } from '@prisma/client'
import type { AnalyticsScope, AnalyticsSectionsRepository } from '../../../domain/analytics/repository/AnalyticsSectionsRepository.js'
import type { AnalyticsRange, ChartGranularity } from '../../../domain/analytics/AnalyticsRange.js'
import {
  INACTIVE_AFTER_DAYS, NEAR_REWARD_POINTS_RATIO, NEAR_REWARD_STAMPS_LEFT, NEVER_USED_AFTER_DAYS,
  OPPORTUNITY_SAMPLE_SIZE, RETURNING_MIN_VISITS, TOP_CUSTOMERS_LIMIT,
  type CustomerRef, type FunnelSection, type HeatmapSection, type Opportunity, type OpportunitiesSection,
  type PeriodTotals, type TiersSection, type TopCustomer,
} from '../../../domain/analytics/sections/AnalyticsSections.js'
import {
  ESTIMABLE_VISIT_TYPES, GIFTCARD_SALE_EVENT_TYPES, PURCHASE_EVENT_TYPES, REDEEM_EVENT_TYPES, REWARD_EVENT_TYPES, SCAN_EVENT_TYPES,
} from '../../../domain/analytics/eventGroups.js'
import type { WalletRevenueRow } from '../../../domain/analytics/sections/Revenue.js'
import { toBusinessTime } from '../sql/businessTime.js'
import { activePassEventScopeSql, eventScopeSql, eventTypesSql, inRangeSql, passScopeSql, scanSeries } from '../sql/analyticsScope.js'

const DAYS_PER_WEEK = 7
const HOURS_PER_DAY = 24
/** `ISODOW` de Postgres: 1 = lunes … 7 = domingo. */
const ISO_MONDAY = 1
const PERCENT = 100
const PERCENT_DECIMALS_FACTOR = 10
const MS_PER_DAY = 86_400_000

const toNumber = (value: bigint | number | null | undefined) => Number(value ?? 0)

function percent(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * PERCENT * PERCENT_DECIMALS_FACTOR) / PERCENT_DECIMALS_FACTOR
}

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * MS_PER_DAY)
}

interface CustomerRow {
  passToken: string
  walletId: string
  walletName: string
  firstName: string
  lastName: string
  total: bigint
}

function toOpportunity(rows: CustomerRow[]): Opportunity {
  return {
    count: toNumber(rows[0]?.total),
    sample: rows.map((r): CustomerRef => ({
      passToken: r.passToken,
      walletId: r.walletId,
      walletName: r.walletName,
      name: `${r.firstName} ${r.lastName}`.trim(),
    })),
  }
}

/** Secciones opcionales de la analítica, calculadas por completo en SQL. */
export class AnalyticsSectionsPrismaRepository implements AnalyticsSectionsRepository {
  constructor(private readonly _db: PrismaClient) {}

  async periodTotals(scope: AnalyticsScope, range: AnalyticsRange): Promise<PeriodTotals> {
    const [events, passes] = await Promise.all([
      this._db.$queryRaw<{ scans: bigint; redemptions: bigint; customers: bigint }[]>`
        SELECT COUNT(*) FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)})::bigint AS scans,
               COUNT(*) FILTER (WHERE ${eventTypesSql(REDEEM_EVENT_TYPES)})::bigint AS redemptions,
               -- Clientes activos sobre pases vigentes: es el numerador de la retención.
               COUNT(DISTINCT e."passId") FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)} AND p."deletedAt" IS NULL)::bigint AS customers
        FROM "PassEvent" e
        JOIN "Pass" p ON p."id" = e."passId"
        WHERE ${eventScopeSql(scope)} AND ${inRangeSql('e."createdAt"', range)}`,
      this._db.$queryRaw<{ active: bigint; created: bigint }[]>`
        SELECT COUNT(*)::bigint AS active,
               COUNT(*) FILTER (WHERE ${inRangeSql('p."createdAt"', range)})::bigint AS created
        FROM "Pass" p
        JOIN "Wallet" w ON w."id" = p."walletId"
        WHERE ${passScopeSql(scope)}`,
    ])
    const activeCustomers = toNumber(events[0]?.customers)
    return {
      scans: toNumber(events[0]?.scans),
      redemptions: toNumber(events[0]?.redemptions),
      newPasses: toNumber(passes[0]?.created),
      activeCustomers,
      retentionRate: percent(activeCustomers, toNumber(passes[0]?.active)),
    }
  }

  scanSeries(scope: AnalyticsScope, range: AnalyticsRange, granularity: ChartGranularity) {
    return scanSeries(this._db, scope, range, granularity)
  }

  async opportunities(scope: AnalyticsScope, now: Date): Promise<OpportunitiesSection> {
    const [nearReward, inactive, neverUsed] = await Promise.all([
      this._customers(scope, this._nearRewardSql(), Prisma.sql`progress DESC`),
      this._customers(
        scope,
        Prisma.sql`stats.visits > 0 AND stats.last_visit < ${daysAgo(now, INACTIVE_AFTER_DAYS)}`,
        Prisma.sql`stats.last_visit DESC`,
      ),
      this._customers(
        scope,
        Prisma.sql`stats.visits = 0 AND p."createdAt" < ${daysAgo(now, NEVER_USED_AFTER_DAYS)}`,
        Prisma.sql`p."createdAt" DESC`,
      ),
    ])
    return { nearReward: toOpportunity(nearReward), inactive: toOpportunity(inactive), neverUsed: toOpportunity(neverUsed) }
  }

  async funnel(scope: AnalyticsScope): Promise<FunnelSection> {
    const rows = await this._db.$queryRaw<{ issued: bigint; visited: bigint; returning: bigint; redeemed: bigint }[]>`
      WITH per_pass AS (
        SELECT p."id",
               COUNT(e."id") FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)}) AS visits,
               COUNT(e."id") FILTER (WHERE ${eventTypesSql(REDEEM_EVENT_TYPES)}) AS redeems
        FROM "Pass" p
        JOIN "Wallet" w ON w."id" = p."walletId"
        LEFT JOIN "PassEvent" e ON e."passId" = p."id"
        WHERE ${passScopeSql(scope)}
        GROUP BY p."id"
      )
      SELECT COUNT(*)::bigint AS issued,
             COUNT(*) FILTER (WHERE visits >= 1)::bigint AS visited,
             COUNT(*) FILTER (WHERE visits >= ${RETURNING_MIN_VISITS})::bigint AS returning,
             COUNT(*) FILTER (WHERE redeems >= 1)::bigint AS redeemed
      FROM per_pass`
    const row = rows[0]
    return {
      issued: toNumber(row?.issued),
      visited: toNumber(row?.visited),
      returning: toNumber(row?.returning),
      redeemed: toNumber(row?.redeemed),
    }
  }

  async heatmap(scope: AnalyticsScope, range: AnalyticsRange): Promise<HeatmapSection> {
    const local = toBusinessTime('e."createdAt"')
    const rows = await this._db.$queryRaw<{ dow: number; hour: number; count: bigint }[]>`
      SELECT EXTRACT(ISODOW FROM ${local})::int AS dow, EXTRACT(HOUR FROM ${local})::int AS hour, COUNT(*)::bigint AS count
      FROM "PassEvent" e
      WHERE ${eventScopeSql(scope)} AND ${eventTypesSql(SCAN_EVENT_TYPES)} AND ${inRangeSql('e."createdAt"', range)}
      GROUP BY dow, hour`
    const cells = Array.from({ length: DAYS_PER_WEEK }, () => new Array<number>(HOURS_PER_DAY).fill(0))
    let total = 0
    for (const r of rows) {
      const count = toNumber(r.count)
      cells[r.dow - ISO_MONDAY][r.hour] = count
      total += count
    }
    return { cells, total }
  }

  async topCustomers(scope: AnalyticsScope, range: AnalyticsRange): Promise<TopCustomer[]> {
    const rows = await this._db.$queryRaw<(Omit<CustomerRow, 'total'> & { visits: bigint; redemptions: bigint; lastVisitAt: Date })[]>`
      SELECT p."token" AS "passToken", p."walletId", w."businessName" AS "walletName", p."firstName", p."lastName",
             COUNT(*) FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)})::bigint AS visits,
             COUNT(*) FILTER (WHERE ${eventTypesSql(REDEEM_EVENT_TYPES)})::bigint AS redemptions,
             MAX(e."createdAt") FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)}) AS "lastVisitAt"
      FROM "PassEvent" e
      JOIN "Pass" p ON p."id" = e."passId"
      JOIN "Wallet" w ON w."id" = p."walletId"
      WHERE ${activePassEventScopeSql(scope)} AND ${inRangeSql('e."createdAt"', range)}
      GROUP BY p."id", w."businessName"
      HAVING COUNT(*) FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)}) > 0
      ORDER BY visits DESC, "lastVisitAt" DESC
      LIMIT ${TOP_CUSTOMERS_LIMIT}`
    return rows.map(r => ({
      passToken: r.passToken,
      walletId: r.walletId,
      walletName: r.walletName,
      name: `${r.firstName} ${r.lastName}`.trim(),
      visits: toNumber(r.visits),
      redemptions: toNumber(r.redemptions),
      lastVisitAt: r.lastVisitAt.toISOString(),
    }))
  }

  async tiers(scope: AnalyticsScope, range: AnalyticsRange): Promise<TiersSection | null> {
    const tierCount = await this._db.walletTier.count({
      where: {
        deletedAt: null,
        wallet: { organizationId: scope.organizationId, ...(scope.walletId ? { id: scope.walletId } : {}) },
      },
    })
    if (tierCount === 0) return null

    const [distribution, upgrades] = await Promise.all([
      this._db.$queryRaw<{ level: number; count: bigint }[]>`
        SELECT COALESCE((p."data"->>'tierLevel')::int, 1) AS level, COUNT(*)::bigint AS count
        FROM "Pass" p
        JOIN "Wallet" w ON w."id" = p."walletId"
        WHERE ${passScopeSql(scope)}
        GROUP BY level
        ORDER BY level ASC`,
      this._db.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*)::bigint AS count
        FROM "PassEvent" e
        WHERE ${eventScopeSql(scope)} AND ${eventTypesSql(['wallet_upgraded'])} AND ${inRangeSql('e."createdAt"', range)}`,
    ])
    return {
      distribution: distribution.map(r => ({ level: Number(r.level), activeCount: toNumber(r.count) })),
      upgradesInPeriod: toNumber(upgrades[0]?.count),
    }
  }

  async revenueByWallet(scope: AnalyticsScope, range: AnalyticsRange): Promise<WalletRevenueRow[]> {
    const metaNumber = (key: string) => Prisma.sql`(e."metadata"->>${key})::float8`
    const hasPurchase = Prisma.sql`e."metadata"->>'purchaseAmount' IS NOT NULL`
    const sumWhere = (value: Prisma.Sql, condition: Prisma.Sql) => Prisma.sql`COALESCE(SUM(${value}) FILTER (WHERE ${condition}), 0)::float8`
    const countWhere = (condition: Prisma.Sql) => Prisma.sql`COUNT(e."id") FILTER (WHERE ${condition})::int`
    const walletFilter = scope.walletId ? Prisma.sql` AND w."id" = ${scope.walletId}` : Prisma.empty

    const rows = await this._db.$queryRaw<WalletRevenueRow[]>`
      SELECT w."id" AS "walletId", w."businessName" AS "walletName", w."type"::text AS "walletType",
             w."settings", w."rules", (w."deletedAt" IS NOT NULL) AS "walletDeleted",
             ${sumWhere(metaNumber('purchaseAmount'), Prisma.sql`${eventTypesSql(PURCHASE_EVENT_TYPES)} AND ${hasPurchase}`)} AS "recordedSales",
             ${countWhere(Prisma.sql`${eventTypesSql(PURCHASE_EVENT_TYPES)} AND ${hasPurchase}`)} AS "recordedVisits",
             ${countWhere(Prisma.sql`${eventTypesSql(ESTIMABLE_VISIT_TYPES)} AND NOT (${hasPurchase})`)} AS "unrecordedVisits",
             ${countWhere(eventTypesSql(REWARD_EVENT_TYPES))} AS "rewards",
             ${sumWhere(metaNumber('cashbackAmount'), eventTypesSql(['cashback_added']))} AS "cashbackGiven",
             ${sumWhere(metaNumber('amount'), eventTypesSql(['cashback_redeemed']))} AS "cashbackRedeemed",
             ${sumWhere(metaNumber('amount'), eventTypesSql(GIFTCARD_SALE_EVENT_TYPES))} AS "giftcardsSold",
             ${sumWhere(metaNumber('amount'), eventTypesSql(['giftcard_redeemed']))} AS "giftcardsUsed"
      FROM "Wallet" w
      LEFT JOIN "PassEvent" e
        ON e."walletId" = w."id" AND ${inRangeSql('e."createdAt"', range)}
      WHERE w."organizationId" = ${scope.organizationId}${walletFilter}
      GROUP BY w."id"
      -- Una wallet eliminada sigue apareciendo en los periodos en que generó ingresos.
      HAVING w."deletedAt" IS NULL OR COUNT(e."id") > 0`
    return rows
  }

  // ── Oportunidades ──────────────────────────────────────────────────────────

  /**
   * Sellos: le faltan ≤ N para completar. Puntos: lleva ≥ X% de la meta sin alcanzarla.
   * Usa las reglas del nivel actual del pase si existe (wallets con upgrades).
   */
  private _nearRewardSql(): Prisma.Sql {
    const stampsTotal = Prisma.sql`COALESCE((t."rules"->>'totalStamps')::numeric, (w."rules"->>'totalStamps')::numeric)`
    const pointsGoal = Prisma.sql`COALESCE((t."rules"->>'rewardThreshold')::numeric, (w."rules"->>'rewardThreshold')::numeric)`
    const stamps = Prisma.sql`(p."data"->>'currentStamps')::numeric`
    const points = Prisma.sql`(p."data"->>'currentPoints')::numeric`
    return Prisma.sql`(
      (w."type" = 'stamps' AND ${stamps} < ${stampsTotal} AND ${stamps} >= ${stampsTotal} - ${NEAR_REWARD_STAMPS_LEFT})
      OR (w."type" = 'points' AND ${points} < ${pointsGoal} AND ${points} >= ${pointsGoal} * ${NEAR_REWARD_POINTS_RATIO})
    )`
  }

  /**
   * Clientes activos que cumplen `condition`, con el total (ventana) y una muestra.
   * Expone `stats.visits`, `stats.last_visit` y `progress` para condición y orden.
   */
  private _customers(scope: AnalyticsScope, condition: Prisma.Sql, orderBy: Prisma.Sql): Promise<CustomerRow[]> {
    return this._db.$queryRaw<CustomerRow[]>`
      SELECT p."token" AS "passToken", p."walletId", w."businessName" AS "walletName", p."firstName", p."lastName",
             COUNT(*) OVER()::bigint AS total
      FROM "Pass" p
      JOIN "Wallet" w ON w."id" = p."walletId"
      LEFT JOIN "WalletTier" t
        ON t."walletId" = p."walletId" AND t."deletedAt" IS NULL
       AND t."level" = COALESCE((p."data"->>'tierLevel')::int, 1)
      CROSS JOIN LATERAL (
        SELECT COUNT(*) FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)}) AS visits,
               MAX(e."createdAt") FILTER (WHERE ${eventTypesSql(SCAN_EVENT_TYPES)}) AS last_visit
        FROM "PassEvent" e WHERE e."passId" = p."id"
      ) stats
      CROSS JOIN LATERAL (
        SELECT COALESCE((p."data"->>'currentStamps')::numeric, (p."data"->>'currentPoints')::numeric, 0) AS progress
      ) prog
      WHERE ${passScopeSql(scope)} AND p."status" = 'active' AND ${condition}
      ORDER BY ${orderBy}
      LIMIT ${OPPORTUNITY_SAMPLE_SIZE}`
  }
}
