/**
 * Servicios externos que intervienen al archivar o restaurar un negocio. Los
 * adaptadores viven en infraestructura (Stripe, WhatsApp, cache de planes).
 */

/** Renovación automática de la suscripción en el proveedor de pagos. */
export interface SubscriptionRenewalGateway {
  /** `true`: termina al final del periodo pagado; `false`: vuelve a renovarse. */
  setCancelAtPeriodEnd(stripeSubscriptionId: string, cancel: boolean): Promise<void>
}

/** Canal de mensajería conectado por el negocio (WhatsApp). */
export interface MessagingSessionGateway {
  /** Cierra la sesión. No falla: un error se registra y el archivado sigue. */
  disconnect(organizationId: string): Promise<void>
}

/** Anula en Apple/Google Wallet los pases ya instalados de un negocio. */
export interface PassVoidingGateway {
  voidPasses(organizationId: string): Promise<void>
}

/** Avisa que cambió el plan efectivo de un negocio (para invalidar caches). */
export type PlanChangedNotifier = (organizationId: string) => void
