import { Prisma } from '@prisma/client'
import type { PrismaClient } from '@prisma/client'
import type { ActivityRepository } from '../../../domain/analytics/repository/ActivityRepository.js'
import type { ActivityActor, ActivityEntry, ActivityFilters, ActivityPage } from '../../../domain/analytics/entities/ActivityEntry.js'
import type { PassEventType } from '../../../domain/analytics/entities/PassEvent.js'
import { encodeActivityCursor, type ActivityCursor } from '../../../domain/analytics/activityCursor.js'
import { passSearchTerms } from '../../../domain/pass/passSearch.js'
import { passSearchCondition } from '../../pass/repository/passSearchSql.js'

/** Se pide un renglón extra para saber si existe una página siguiente. */
const LOOKAHEAD_ROWS = 1

interface EventKeyRow {
  id: string
  createdAt: Date
}

/**
 * Historial de actividad con paginación por keyset. La selección (filtros, búsqueda
 * sin acentos y orden) se resuelve en SQL; el detalle se carga después con Prisma.
 * Igual que el resto de analytics, excluye pases eliminados.
 */
export class ActivityPrismaRepository implements ActivityRepository {
  constructor(private readonly _db: PrismaClient) {}

  async findPage(organizationId: string, filters: ActivityFilters, cursor: ActivityCursor | null, limit: number): Promise<ActivityPage> {
    const keys = await this._selectKeys(organizationId, filters, cursor, limit + LOOKAHEAD_ROWS)
    const hasMore = keys.length > limit
    const pageKeys = hasMore ? keys.slice(0, limit) : keys
    const last = pageKeys.at(-1)
    return {
      items: await this._hydrate(pageKeys),
      nextCursor: hasMore && last ? encodeActivityCursor({ createdAt: last.createdAt, id: last.id }) : null,
    }
  }

  async findAll(organizationId: string, filters: ActivityFilters, maxRows: number): Promise<ActivityEntry[]> {
    return this._hydrate(await this._selectKeys(organizationId, filters, null, maxRows))
  }

  private async _selectKeys(
    organizationId: string,
    filters: ActivityFilters,
    cursor: ActivityCursor | null,
    limit: number,
  ): Promise<EventKeyRow[]> {
    const terms = passSearchTerms(filters.search)
    const conditions: Prisma.Sql[] = [
      Prisma.sql`e."organizationId" = ${organizationId}`,
      Prisma.sql`p."deletedAt" IS NULL`,
    ]
    if (filters.types?.length) conditions.push(Prisma.sql`e."type"::text IN (${Prisma.join(filters.types)})`)
    if (filters.walletId) conditions.push(Prisma.sql`e."walletId" = ${filters.walletId}`)
    if (filters.from) conditions.push(Prisma.sql`e."createdAt" >= ${filters.from}`)
    if (filters.to) conditions.push(Prisma.sql`e."createdAt" < ${filters.to}`)
    if (cursor) conditions.push(keysetBefore(cursor))
    if (terms.length) conditions.push(passSearchCondition(terms, 'p'))

    return this._db.$queryRaw<EventKeyRow[]>`
      SELECT e."id", e."createdAt"
      FROM "PassEvent" e
      JOIN "Pass" p ON p."id" = e."passId"
      WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY e."createdAt" DESC, e."id" DESC
      LIMIT ${limit}`
  }

  private async _hydrate(keys: EventKeyRow[]): Promise<ActivityEntry[]> {
    if (!keys.length) return []

    const events = await this._db.passEvent.findMany({
      where: { id: { in: keys.map(k => k.id) } },
      include: {
        pass: {
          select: {
            token: true,
            firstName: true,
            lastName: true,
            wallet: { select: { businessName: true } },
          },
        },
      },
    })

    const actorIds = [...new Set(events.flatMap(e => [e.createdBy, e.actedByStaffId]).filter((id): id is string => !!id))]
    const admins = actorIds.length
      ? await this._db.admin.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } })
      : []
    const emailById = new Map(admins.map(a => [a.id, a.email]))

    const byId = new Map(events.map(e => [e.id, e]))
    return keys
      .map(k => byId.get(k.id))
      .filter((e): e is NonNullable<typeof e> => !!e)
      .map((e): ActivityEntry => ({
        id: e.id,
        type: e.type as PassEventType,
        createdAt: e.createdAt.toISOString(),
        walletId: e.walletId,
        walletName: e.pass.wallet.businessName,
        passToken: e.pass.token,
        customerFirstName: e.pass.firstName,
        customerLastName: e.pass.lastName,
        tierLevel: e.tierLevel,
        metadata: (e.metadata as Record<string, unknown> | null) ?? null,
        actor: toActor(e.createdBy, e.actedByStaffId, emailById),
      }))
  }
}

function toActor(createdBy: string | null, actedByStaffId: string | null, emailById: Map<string, string>): ActivityActor {
  if (actedByStaffId) return { kind: 'support', email: emailById.get(actedByStaffId) ?? null }
  if (createdBy) return { kind: 'member', email: emailById.get(createdBy) ?? null }
  return { kind: 'system' }
}

/**
 * "Eventos anteriores al cursor" en orden (createdAt DESC, id DESC). La fecha se toma
 * del propio evento en la BD (sin pasar por JS: evita desfases de zona horaria y de
 * precisión); la del cursor solo se usa si ese evento ya no existe.
 */
function keysetBefore(cursor: ActivityCursor): Prisma.Sql {
  return Prisma.sql`(e."createdAt", e."id") < (
    COALESCE((SELECT c."createdAt" FROM "PassEvent" c WHERE c."id" = ${cursor.id}), ${cursor.createdAt}),
    ${cursor.id}
  )`
}
