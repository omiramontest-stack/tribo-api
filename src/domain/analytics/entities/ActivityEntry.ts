import type { PassEventType } from './PassEvent.js'

/** Quién originó un evento de actividad. */
export type ActivityActor =
  /** Un miembro del negocio (empleado/admin). */
  | { kind: 'member'; email: string | null }
  /** Un empleado de Tribo durante una sesión de soporte. */
  | { kind: 'support'; email: string | null }
  /** Sin usuario: escáner público, procesos automáticos o registros antiguos. */
  | { kind: 'system' }

/** Un renglón del historial de actividad de la organización. */
export interface ActivityEntry {
  id: string
  type: PassEventType
  createdAt: string
  walletId: string
  walletName: string
  passToken: string
  customerFirstName: string
  customerLastName: string
  tierLevel: number | null
  /** Detalle propio del tipo de evento (sellos, montos, canal…). */
  metadata: Record<string, unknown> | null
  actor: ActivityActor
}

export interface ActivityFilters {
  types?: PassEventType[]
  walletId?: string
  /** Nombre, teléfono o correo del cliente (sin acentos, cualquier orden). */
  search?: string
  from?: Date
  to?: Date
}

export interface ActivityPage {
  items: ActivityEntry[]
  /** `null` cuando no hay más resultados. */
  nextCursor: string | null
}
