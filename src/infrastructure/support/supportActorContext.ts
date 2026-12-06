/**
 * Propaga el empleado de Tribo que actúa en modo soporte a través del call-stack
 * (AsyncLocalStorage), para atribuir registros sin tocar las firmas de los casos de uso.
 */
import { AsyncLocalStorage } from 'async_hooks'

interface SupportActor {
  staffAdminId: string
}

const _store = new AsyncLocalStorage<SupportActor>()

export function runAsSupportActor<T>(staffAdminId: string, fn: () => T): T {
  return _store.run({ staffAdminId }, fn)
}

/** Empleado de Tribo de la request actual, o null fuera del modo soporte. */
export function getSupportActorId(): string | null {
  return _store.getStore()?.staffAdminId ?? null
}
