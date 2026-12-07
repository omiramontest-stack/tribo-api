import type { Plan } from './entities/Plan.js'
import type { Subscription } from './entities/Subscription.js'

/** Días que se conserva el plan tras cancelar o fallar un pago. */
export const GRACE_PERIOD_DAYS = 5
const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * Plan que realmente aplica a una suscripción hoy:
 * - activa → su plan;
 * - en prueba → su plan mientras la prueba siga vigente;
 * - cancelada o con pago fallido → su plan durante la gracia; después, el de prueba.
 * Sin suscripción o con la prueba vencida → `null` (sin plan).
 */
export function resolveActivePlan(subscription: Subscription | null, plans: readonly Plan[], now: Date = new Date()): Plan | null {
  if (!subscription) return null
  const ownPlan = () => plans.find(p => p.id === subscription.planId) ?? null

  switch (subscription.status) {
    case 'active':
      return ownPlan()
    case 'trialing':
      return subscription.trialEndsAt != null && new Date(subscription.trialEndsAt) > now ? ownPlan() : null
    case 'cancelled':
    case 'past_due': {
      if (!subscription.cancelledAt) return ownPlan() // pago fallido sin cancelación: gracia implícita
      const daysSince = (now.getTime() - new Date(subscription.cancelledAt).getTime()) / MS_PER_DAY
      return daysSince <= GRACE_PERIOD_DAYS ? ownPlan() : plans.find(p => p.slug === 'trial') ?? null
    }
    default:
      return null
  }
}
