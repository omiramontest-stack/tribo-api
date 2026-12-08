import type { PrismaClient } from '@prisma/client'
import { PassEventType } from '@prisma/client'
import type {
  AnalyticsRepository,
  OrgSummary,
  WalletSummary,
  DayCount,
  ActivityFeedItem,
  TopWallet,
  TopCustomer,
  WalletInsights,
  EventBreakdownItem,
  WalletTierBreakdown,
  OrgTierSummary,
  AnalyticsChart,
} from '../../../domain/analytics/repository/AnalyticsRepository.js'
import { localDateKey } from '../utils/tzDate.js'
import { chartGranularity, rangeDayKeys, type AnalyticsRange } from '../../../domain/analytics/AnalyticsRange.js'
import { SCAN_EVENT_TYPES, REDEEM_EVENT_TYPES } from '../../../domain/analytics/eventGroups.js'
import { toBusinessTime } from '../sql/businessTime.js'
import { scanSeries } from '../sql/analyticsScope.js'

const SCAN_TYPES = [...SCAN_EVENT_TYPES] as PassEventType[]
const REDEEM_TYPES = [...REDEEM_EVENT_TYPES] as PassEventType[]
/** Visitas y canjes: un canje no siempre es visita (p. ej. reclamar el premio de sellos). */
const VISIT_OR_REDEEM_TYPES = [...new Set([...SCAN_TYPES, ...REDEEM_TYPES])]
const INACTIVE_THRESHOLD_DAYS = 30
const MS_PER_DAY = 24 * 60 * 60 * 1000

function sinceDate(days: number): Date {
  return new Date(Date.now() - days * MS_PER_DAY)
}

/**
 * Pases vigentes. Solo para métricas de ESTADO actual (pases activos, retención, feed);
 * las históricas (escaneos, canjes, eventos) incluyen pases eliminados después, para que
 * borrar un pase no reescriba periodos anteriores.
 */
const ACTIVE_PASS = { deletedAt: null } as const
/** Ventana de la tendencia semanal de cada wallet (últimos 7 días vs. los 7 anteriores). */
const TREND_WINDOW_DAYS = 7

/** Rellena con 0 los días sin eventos para que el gráfico sea continuo. */
function fillChartDays(range: AnalyticsRange, rows: { day: string; count: bigint }[]): DayCount[] {
  const counts = new Map(rows.map(r => [r.day, Number(r.count)]))
  return rangeDayKeys(range).map(date => ({ date, count: counts.get(date) ?? 0 }))
}

export class AnalyticsPrismaRepository implements AnalyticsRepository {
  constructor(private readonly _db: PrismaClient) {}

  async getOrgSummary(organizationId: string, range: AnalyticsRange): Promise<OrgSummary> {
    const inRange = { gte: range.from, lt: range.to }

    const [activeWallets, totalPasses, newPassesInPeriod, totalScans, totalRedemptions, activePassIds] = await Promise.all([
      this._db.wallet.count({ where: { organizationId, deletedAt: null } }),
      this._db.pass.count({ where: { wallet: { organizationId }, deletedAt: null } }),
      this._db.pass.count({ where: { wallet: { organizationId }, deletedAt: null, createdAt: inRange } }),
      this._db.passEvent.count({ where: { organizationId, type: { in: SCAN_TYPES }, createdAt: inRange } }),
      this._db.passEvent.count({ where: { organizationId, type: { in: REDEEM_TYPES }, createdAt: inRange } }),
      this._db.passEvent.findMany({
        where: { organizationId, type: { in: SCAN_TYPES }, createdAt: inRange, pass: ACTIVE_PASS },
        select: { passId: true },
        distinct: ['passId'],
      }),
    ])

    const retentionRate = totalPasses === 0 ? 0
      : Math.round((activePassIds.length / totalPasses) * 1000) / 10

    return { activeWallets, totalPasses, totalScans, totalRedemptions, retentionRate, newPassesInPeriod }
  }

  async getOrgChartByDay(organizationId: string, range: AnalyticsRange): Promise<DayCount[]> {

    // GROUP BY en SQL: evita cargar todos los eventos en memoria del proceso.
    // toBusinessTime convierte de UTC a la hora local del negocio antes de truncar el día.
    const rows = await this._db.$queryRaw<{ day: string; count: bigint }[]>`
      SELECT TO_CHAR(DATE_TRUNC('day', ${toBusinessTime('"createdAt"')}), 'YYYY-MM-DD') AS day,
             COUNT(*)::bigint AS count
      FROM "PassEvent"
      WHERE "organizationId" = ${organizationId}
        AND "type"::text = ANY(${SCAN_TYPES}::text[])
        AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
      GROUP BY day
      ORDER BY day ASC`

    return fillChartDays(range, rows)
  }

  async getOrgChart(organizationId: string, range: AnalyticsRange): Promise<AnalyticsChart> {
    const granularity = chartGranularity(range)
    const points = await scanSeries(this._db, { organizationId }, range, granularity)
    return { granularity, points: points.map(p => ({ date: p.key, count: p.count })) }
  }

  async getOrgActivityFeed(organizationId: string, limit: number): Promise<ActivityFeedItem[]> {
    const events = await this._db.passEvent.findMany({
      where: { organizationId, pass: ACTIVE_PASS },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        pass: {
          select: { firstName: true, lastName: true, wallet: { select: { businessName: true } } },
        },
      },
    })

    return events.map((e) => ({
      type: e.type,
      passFirstName: e.pass.firstName,
      passLastName: e.pass.lastName,
      walletName: e.pass.wallet.businessName,
      createdAt: e.createdAt.toISOString(),
    }))
  }

  async getOrgTopWallets(organizationId: string, range: AnalyticsRange): Promise<TopWallet[]> {
    // La tendencia compara siempre la última semana contra la anterior, sin importar el rango.
    const since7d = sinceDate(TREND_WINDOW_DAYS)
    const since14d = sinceDate(TREND_WINDOW_DAYS * 2)

    const [wallets, activeCountsByWallet, periodCounts, counts7d, counts14to7] = await Promise.all([
      this._db.wallet.findMany({
        where: { organizationId, deletedAt: null },
        select: { id: true, businessName: true, type: true },
      }),
      this._db.pass.groupBy({
        by: ['walletId'],
        where: { wallet: { organizationId }, deletedAt: null },
        _count: true,
      }),
      this._db.passEvent.groupBy({
        by: ['walletId'],
        where: { organizationId, type: { in: SCAN_TYPES }, createdAt: { gte: range.from, lt: range.to } },
        _count: true,
      }),
      this._db.passEvent.groupBy({
        by: ['walletId'],
        where: { organizationId, type: { in: SCAN_TYPES }, createdAt: { gte: since7d } },
        _count: true,
      }),
      this._db.passEvent.groupBy({
        by: ['walletId'],
        where: { organizationId, type: { in: SCAN_TYPES }, createdAt: { gte: since14d, lt: since7d } },
        _count: true,
      }),
    ])

    const toMap = (rows: { walletId: string; _count: number }[]) =>
      new Map(rows.map(r => [r.walletId, r._count]))

    const activeMap = new Map(activeCountsByWallet.map(r => [r.walletId, r._count]))
    const periodMap = toMap(periodCounts)
    const map7d = toMap(counts7d)
    const map14to7 = toMap(counts14to7)

    return wallets
      .map((w) => {
        const activeCount = activeMap.get(w.id) ?? 0
        const totalScans = periodMap.get(w.id) ?? 0
        const scans7d = map7d.get(w.id) ?? 0
        const scansLast14to7 = map14to7.get(w.id) ?? 0
        const delta7d = scansLast14to7 === 0 ? 0 : Math.round(((scans7d - scansLast14to7) / scansLast14to7) * 1000) / 10
        return { walletId: w.id, walletName: w.businessName, walletType: w.type, activeCount, totalScans, delta7d }
      })
      .sort((a, b) => b.totalScans - a.totalScans)
  }

  async getOrgEventBreakdown(organizationId: string, range: AnalyticsRange): Promise<EventBreakdownItem[]> {
    const rows = await this._db.passEvent.groupBy({
      by: ['type'],
      where: { organizationId, createdAt: { gte: range.from, lt: range.to } },
      _count: true,
      orderBy: { _count: { type: 'desc' } },
    })

    const total = rows.reduce((sum, r) => sum + r._count, 0)
    return rows.map(r => ({
      type: r.type,
      count: r._count,
      percent: total === 0 ? 0 : Math.round((r._count / total) * 1000) / 10,
    }))
  }

  async getOrgTierSummary(organizationId: string, range: AnalyticsRange): Promise<OrgTierSummary> {
    const [upgradedPassIds, upgradesInPeriod, distRows] = await Promise.all([
      this._db.passEvent.findMany({
        where: { organizationId, type: PassEventType.wallet_upgraded, pass: ACTIVE_PASS },
        select: { passId: true },
        distinct: ['passId'],
      }),
      this._db.passEvent.count({
        where: { organizationId, type: PassEventType.wallet_upgraded, createdAt: { gte: range.from, lt: range.to } },
      }),
      // Distribución por nivel agregada a través de todas las wallets de la org.
      this._db.$queryRaw<{ level: number; count: bigint }[]>`
        SELECT COALESCE((p."data"->>'tierLevel')::int, 1) AS level,
               COUNT(*)::bigint AS count
        FROM "Pass" p
        JOIN "Wallet" w ON w.id = p."walletId"
        WHERE w."organizationId" = ${organizationId} AND p."deletedAt" IS NULL
        GROUP BY level
        ORDER BY level ASC`,
    ])

    return {
      upgradedPasses: upgradedPassIds.length,
      upgradesInPeriod,
      distribution: distRows.map(r => ({ level: Number(r.level), activeCount: Number(r.count) })),
    }
  }

  async getWalletSummary(walletId: string, range: AnalyticsRange): Promise<WalletSummary> {
    const since30d = sinceDate(INACTIVE_THRESHOLD_DAYS)
    const inRange = { gte: range.from, lt: range.to }

    const [totalIssued, activeCount, totalScans, totalRedemptions, redeemingPassIds, recentPassIds] = await Promise.all([
      this._db.pass.count({ where: { walletId } }),
      this._db.pass.count({ where: { walletId, deletedAt: null } }),
      this._db.passEvent.count({ where: { walletId, type: { in: SCAN_TYPES }, createdAt: inRange } }),
      this._db.passEvent.count({ where: { walletId, type: { in: REDEEM_TYPES }, createdAt: inRange } }),
      this._db.passEvent.findMany({
        where: { walletId, type: { in: REDEEM_TYPES }, createdAt: inRange, pass: ACTIVE_PASS },
        select: { passId: true },
        distinct: ['passId'],
      }),
      this._db.passEvent.findMany({
        where: { walletId, type: { in: SCAN_TYPES }, createdAt: { gte: since30d }, pass: ACTIVE_PASS },
        select: { passId: true },
        distinct: ['passId'],
      }),
    ])

    // % de pases activos que canjearon al menos una vez en el periodo
    const redemptionRate = activeCount === 0 ? 0
      : Math.round((redeemingPassIds.length / activeCount) * 1000) / 10

    // Estado actual (no depende del periodo): pases sin visitas en los últimos 30 días.
    const inactiveCount = Math.max(0, activeCount - recentPassIds.length)

    return { totalIssued, activeCount, totalScans, totalRedemptions, redemptionRate, inactiveCount }
  }

  async getWalletChartByDay(walletId: string, range: AnalyticsRange): Promise<DayCount[]> {

    const rows = await this._db.$queryRaw<{ day: string; count: bigint }[]>`
      SELECT TO_CHAR(DATE_TRUNC('day', ${toBusinessTime('"createdAt"')}), 'YYYY-MM-DD') AS day,
             COUNT(*)::bigint AS count
      FROM "PassEvent"
      WHERE "walletId" = ${walletId}
        AND "type"::text = ANY(${SCAN_TYPES}::text[])
        AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
      GROUP BY day
      ORDER BY day ASC`

    return fillChartDays(range, rows)
  }

  async getWalletInsights(walletId: string, range: AnalyticsRange): Promise<WalletInsights> {

    // Todas las agregaciones se hacen en la base de datos — sin carga in-memory.
    // Con millones de eventos, esto pasa de OOM a microsegundos de procesamiento SQL.
    const [hourRows, dayRows, topPassRows] = await Promise.all([
      // Mejor hora del día (en timezone local del negocio)
      this._db.$queryRaw<{ hour: number; count: bigint }[]>`
        SELECT EXTRACT(HOUR FROM ${toBusinessTime('"createdAt"')})::int AS hour,
               COUNT(*)::bigint AS count
        FROM "PassEvent"
        WHERE "walletId" = ${walletId}
          AND "type"::text = ANY(${SCAN_TYPES}::text[])
          AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
        GROUP BY hour
        ORDER BY count DESC
        LIMIT 1`,

      // Mejor día de la semana (0=domingo, 6=sábado)
      this._db.$queryRaw<{ dow: number; count: bigint }[]>`
        SELECT EXTRACT(DOW FROM ${toBusinessTime('"createdAt"')})::int AS dow,
               COUNT(*)::bigint AS count
        FROM "PassEvent"
        WHERE "walletId" = ${walletId}
          AND "type"::text = ANY(${SCAN_TYPES}::text[])
          AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
        GROUP BY dow
        ORDER BY count DESC
        LIMIT 1`,

      // Top 10 clientes acumulado across todos sus passes (activos, completados, archivados).
      // Agrupa por phone para que las renovaciones sumen en lugar de fragmentar el ranking.
      this._db.$queryRaw<{ phone: string; firstName: string; lastName: string; eventCount: bigint; completions: bigint }[]>`
        SELECT p."phone", p."firstName", p."lastName",
               COUNT(*) FILTER (WHERE e."type"::text = ANY(${SCAN_TYPES}::text[]))::bigint AS "eventCount",
               -- Premios/canjes de cualquier tipo de wallet (no solo tarjetas de sellos).
               COUNT(*) FILTER (WHERE e."type"::text = ANY(${REDEEM_TYPES}::text[]))::bigint AS "completions"
        FROM "PassEvent" e
        JOIN "Pass" p ON p.id = e."passId"
        WHERE e."walletId" = ${walletId}
          AND e."type"::text = ANY(${VISIT_OR_REDEEM_TYPES}::text[])
          AND e."createdAt" >= ${range.from} AND e."createdAt" < ${range.to}
        GROUP BY p."phone", p."firstName", p."lastName"
        HAVING COUNT(*) FILTER (WHERE e."type"::text = ANY(${SCAN_TYPES}::text[])) > 0
        ORDER BY "eventCount" DESC
        LIMIT 10`,
    ])

    const bestHour = hourRows[0] ? hourRows[0].hour : null
    const bestDayOfWeek = dayRows[0] ? dayRows[0].dow : null
    const topCustomers: TopCustomer[] = topPassRows.map(r => ({
      phone: r.phone,
      firstName: r.firstName,
      lastName: r.lastName,
      eventCount: Number(r.eventCount),
      completions: Number(r.completions),
    }))

    return { bestHour, bestDayOfWeek, topCustomers }
  }

  async getWalletTierBreakdown(walletId: string): Promise<WalletTierBreakdown> {
    const [distRows, funnelRows, engagementRows] = await Promise.all([
      // Distribución: pases activos por nivel actual. Los pases sin `tierLevel`
      // (pre-tiers) cuentan como Nivel 1 vía COALESCE.
      this._db.$queryRaw<{ level: number; count: bigint }[]>`
        SELECT COALESCE(("data"->>'tierLevel')::int, 1) AS level,
               COUNT(*)::bigint AS count
        FROM "Pass"
        WHERE "walletId" = ${walletId} AND "deletedAt" IS NULL
        GROUP BY level
        ORDER BY level ASC`,

      // Funnel: pases distintos que evolucionaron a cada nivel (≥2).
      this._db.$queryRaw<{ level: number; count: bigint }[]>`
        SELECT "tierLevel" AS level,
               COUNT(DISTINCT "passId")::bigint AS count
        FROM "PassEvent"
        WHERE "walletId" = ${walletId}
          AND "type" = 'wallet_upgraded'
          AND "tierLevel" IS NOT NULL
        GROUP BY "tierLevel"
        ORDER BY level ASC`,

      // Engagement: escaneos y redenciones acumulados por nivel.
      this._db.$queryRaw<{ level: number; scans: bigint; redemptions: bigint }[]>`
        SELECT COALESCE("tierLevel", 1) AS level,
               COUNT(*) FILTER (WHERE "type"::text = ANY(${SCAN_TYPES}::text[]))::bigint AS scans,
               COUNT(*) FILTER (WHERE "type"::text = ANY(${REDEEM_TYPES}::text[]))::bigint AS redemptions
        FROM "PassEvent"
        WHERE "walletId" = ${walletId}
          AND "type"::text = ANY(${VISIT_OR_REDEEM_TYPES}::text[])
        GROUP BY level
        ORDER BY level ASC`,
    ])

    return {
      distribution: distRows.map(r => ({ level: Number(r.level), activeCount: Number(r.count) })),
      funnel: funnelRows.map(r => ({ level: Number(r.level), reachedCount: Number(r.count) })),
      engagement: engagementRows.map(r => ({
        level: Number(r.level),
        scans: Number(r.scans),
        redemptions: Number(r.redemptions),
      })),
    }
  }
}
