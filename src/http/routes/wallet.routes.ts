import { z } from 'zod'
import { MAX_SOCIAL_HANDLE_LENGTH } from '../../domain/wallet/socialProfiles.js'
import type { UpdateWalletSettingsUseCase } from '../../application/wallet/useCases/UpdateWalletSettingsUseCase.js'
import {
  MAX_MONEY_AMOUNT, MAX_STAMPS_PER_SCAN, MIN_STAMPS_PER_SCAN, PURCHASE_AMOUNT_MODES,
} from '../../domain/wallet/entities/WalletSettings.js'
import type { FastifyInstance } from 'fastify'
import type { CreateWalletUseCase } from '../../application/wallet/useCases/CreateWalletUseCase.js'
import type { GetWalletsUseCase } from '../../application/wallet/useCases/GetWalletsUseCase.js'
import type { GetWalletByIdUseCase } from '../../application/wallet/useCases/GetWalletByIdUseCase.js'
import type { DeleteWalletUseCase } from '../../application/wallet/useCases/DeleteWalletUseCase.js'
import type { UpdateWalletUseCase } from '../../application/wallet/useCases/UpdateWalletUseCase.js'
import type { StampIcon } from '../../domain/wallet/entities/WalletRules.js'
import { authenticate, requireOrgContext } from '../middlewares/authenticate.js'
import { MAX_GIFTCARD_PRESETS, normalizePresetAmounts } from '../../domain/pass/giftcardIssuance.js'
import { presentWallet } from '../utils/walletPresenter.js'
import { standardWalletTerms } from '../../domain/wallet/walletTerms.js'
import type { Wallet } from '../../domain/wallet/entities/Wallet.js'
import type { GetPlanUsageUseCase } from '../../application/billing/useCases/GetPlanUsageUseCase.js'
import { assertCanCreateWallet, PlanLimitError } from '../../domain/billing/planUsage.js'

/** Catálogo completo de íconos de sello disponibles. */
export const STAMP_ICONS = [
  { id: 'check',    label: 'Check',        emoji: '✔️',  category: 'general'    },
  { id: 'star',     label: 'Estrella',     emoji: '⭐',  category: 'general'    },
  { id: 'heart',    label: 'Corazón',      emoji: '❤️',  category: 'general'    },
  { id: 'bolt',     label: 'Rayo',         emoji: '⚡',  category: 'general'    },
  { id: 'fire',     label: 'Fuego',        emoji: '🔥',  category: 'general'    },
  { id: 'crown',    label: 'Corona',       emoji: '👑',  category: 'general'    },
  { id: 'gem',      label: 'Gema',         emoji: '💎',  category: 'general'    },
  { id: 'gift',     label: 'Regalo',       emoji: '🎁',  category: 'general'    },
  { id: 'music',    label: 'Música',       emoji: '🎵',  category: 'general'    },
  { id: 'leaf',     label: 'Hoja',         emoji: '🍃',  category: 'general'    },
  { id: 'flower',   label: 'Flor',         emoji: '🌸',  category: 'general'    },
  { id: 'paw',      label: 'Huella',       emoji: '🐾',  category: 'mascotas'   },
  { id: 'coffee',   label: 'Café',         emoji: '☕',  category: 'alimentos'  },
  { id: 'pizza',    label: 'Pizza',        emoji: '🍕',  category: 'alimentos'  },
  { id: 'beer',     label: 'Cerveza',      emoji: '🍺',  category: 'alimentos'  },
  { id: 'burger',   label: 'Hamburguesa',  emoji: '🍔',  category: 'alimentos'  },
  { id: 'icecream', label: 'Helado',       emoji: '🍦',  category: 'alimentos'  },
  { id: 'custom',   label: 'Personalizado', emoji: '🎨', category: 'custom'     },
] as const

/** Usuario de una red social ("cafeluna", "@cafeluna") o la URL del perfil. */
const socialHandleSchema = z.string().trim().max(MAX_SOCIAL_HANDLE_LENGTH).nullable().optional()

const stampIconIds = STAMP_ICONS.map(i => i.id) as [StampIcon, ...StampIcon[]]

export const rulesSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('stamps'),
    totalStamps: z.number().int().min(1),
    reward: z.string(),
    stampIcon: z.enum(stampIconIds).optional(),
    stampCustomSvg: z.string().optional(),
    expiresInDays: z.number().int().positive().nullable(),
  }),
  z.object({ type: z.literal('membership'), level: z.string(), expiresInDays: z.number().int().positive().nullable() }),
  z.object({ type: z.literal('points'), pointsLabel: z.string(), reward: z.string(), rewardThreshold: z.number().int().min(1), expiresInDays: z.number().int().positive().nullable() }),
  z.object({ type: z.literal('cashback'), cashbackPercent: z.number().positive().max(100), currency: z.string().min(1), expiresInDays: z.number().int().positive().nullable() }),
  z.object({ type: z.literal('daypass'), eventName: z.string().min(1), eventDate: z.string().min(1), venue: z.string().min(1), imageUrl: z.string().url().nullable().optional().transform(v => v ?? null) }),
  z.object({ type: z.literal('bundle'), totalUses: z.number().int().min(1), label: z.string().min(1), expiresInDays: z.number().int().positive().nullable() }),
  z.object({
    type: z.literal('giftcard'),
    initialBalance: z.number().positive().max(MAX_MONEY_AMOUNT).nullable(),
    presetAmounts: z.array(z.number().positive().max(MAX_MONEY_AMOUNT)).max(MAX_GIFTCARD_PRESETS).transform(normalizePresetAmounts).optional(),
    currency: z.string().min(1),
    expiresInDays: z.number().int().positive().nullable(),
  }),
  z.object({ type: z.literal('coupon'), discount: z.number().positive(), discountType: z.enum(['percent', 'fixed']), currency: z.string().optional(), expiresInDays: z.number().int().positive().nullable() }),
])

// Color hex de 6 dígitos — los del theme alimentan el render directamente (hexToRgb).
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Must be a 6-digit hex color, e.g. #1A1A1A')

// Personalización visual del negocio. Todo opcional: lo no enviado cae al default
// (fondo = primaryColor, texto/label blanco, QR, fondo plano).
export const themeSchema = z.object({
  colors: z.object({
    background: hexColor.optional(),
    foreground: hexColor.optional(),
    label: hexColor.optional(),
    accent: hexColor.optional(),
    gradientTo: hexColor.nullable().optional(),
  }).optional(),
  typography: z.object({
    fontKey: z.enum(['system', 'rounded', 'serif', 'mono']).optional(),
  }).optional(),
  assets: z.object({
    logoUrl: z.string().url().nullable().optional(),
    stripImageUrl: z.string().url().nullable().optional(),
  }).optional(),
  barcode: z.object({
    format: z.enum(['qr', 'pdf417', 'code128']).optional(),
    altText: z.string().nullable().optional(),
  }).optional(),
  back: z.object({
    website: z.string().url().nullable().optional(),
    phone: z.string().nullable().optional(),
    address: z.string().nullable().optional(),
    instagram: socialHandleSchema,
    facebook: socialHandleSchema,
    tiktok: socialHandleSchema,
  }).optional(),
})

const standardTermsSchema = z.object({
  businessName: z.string().trim().min(1).max(120),
  rules: rulesSchema,
})

const createSchema = z.object({
  type: z.enum(['stamps', 'membership', 'points', 'cashback', 'daypass', 'bundle', 'giftcard', 'coupon']),
  businessName: z.string().min(1),
  logoUrl: z.string().url().or(z.literal('')).nullable().optional(),
  primaryColor: z.string(),
  accentColor: z.string(),
  description: z.string(),
  rules: rulesSchema,
  businessRules: z.string().nullable().optional(),
  theme: themeSchema.nullable().optional(),
})

// Schema para edición parcial de wallet — todos los campos son opcionales
const updateSchema = z.object({
  businessName: z.string().min(1).optional(),
  logoUrl: z.string().url().or(z.literal('')).nullable().optional(),
  primaryColor: z.string().optional(),
  accentColor: z.string().optional(),
  description: z.string().optional(),
  rules: rulesSchema.optional(),
  businessRules: z.string().nullable().optional(),
  theme: themeSchema.nullable().optional(),
}).refine(data => Object.keys(data).length > 0, { message: 'At least one field must be provided' })

const settingsSchema = z.object({
  maxStampsPerScan: z.number().int().min(MIN_STAMPS_PER_SCAN).max(MAX_STAMPS_PER_SCAN).optional(),
  purchaseAmount: z.enum(PURCHASE_AMOUNT_MODES).optional(),
  averageTicket: z.number().positive().max(MAX_MONEY_AMOUNT).nullable().optional(),
  rewardCost: z.number().positive().max(MAX_MONEY_AMOUNT).nullable().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
})

export function walletRoutes(
  createWallet: CreateWalletUseCase,
  getWallets: GetWalletsUseCase,
  getWalletById: GetWalletByIdUseCase,
  deleteWallet: DeleteWalletUseCase,
  updateWallet: UpdateWalletUseCase,
  updateWalletSettings: UpdateWalletSettingsUseCase,
  getPlanUsage: GetPlanUsageUseCase,
) {
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', authenticate)
    app.addHook('preHandler', requireOrgContext)

    app.get('/organizations/:orgId/wallets', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      const wallets = await getWallets.run({ organizationId: request.admin.organizationId!, adminId: request.admin.adminId })
      reply.send(wallets.map(presentWallet))
    })

    app.get('/organizations/:orgId/wallets/:id', async (request, reply) => {
      const { orgId, id } = request.params as { orgId: string; id: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      reply.send(presentWallet(await getWalletById.run({ id, adminId: request.admin.adminId, organizationId: request.admin.organizationId! })))
    })

    // Términos estándar para la vista previa del editor (wallet aún sin guardar o con reglas
    // modificadas). Cálculo puro: no lee ni escribe nada.
    app.post('/organizations/:orgId/wallets/standard-terms', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      const body = standardTermsSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })
      reply.send({ standardTerms: standardWalletTerms(body.data as Pick<Wallet, 'businessName' | 'rules'>) })
    })

    app.post('/organizations/:orgId/wallets', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const body = createSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      // Cupo compartido: cuentan las wallets de todos los negocios del plan.
      const usage = await getPlanUsage.run(request.admin.organizationId!)
      if (usage.wallets.max === 0) {
        return reply.code(403).send({ error: 'SUBSCRIPTION_REQUIRED', message: 'Necesitas un plan activo para crear wallets' })
      }
      try {
        assertCanCreateWallet(usage.wallets, usage.sharedAcrossBusinesses)
      } catch (error) {
        if (error instanceof PlanLimitError) return reply.code(403).send({ error: error.code, message: error.message })
        throw error
      }

      reply.code(201).send(presentWallet(
        await createWallet.run({ ...body.data, organizationId: request.admin.organizationId!, adminId: request.admin.adminId }),
      ))
    })

    app.put('/organizations/:orgId/wallets/:id', async (request, reply) => {
      const { orgId, id } = request.params as { orgId: string; id: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const body = updateSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      reply.send(presentWallet(
        await updateWallet.run({
          id,
          organizationId: request.admin.organizationId!,
          adminId: request.admin.adminId,
          ...body.data,
        }),
      ))
    })

    // Configuración operativa (escaneo y ganancias): no modifica el diseño de los pases.
    app.patch('/organizations/:orgId/wallets/:id/settings', async (request, reply) => {
      const { orgId, id } = request.params as { orgId: string; id: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const body = settingsSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      reply.send(presentWallet(await updateWalletSettings.run({
        walletId: id,
        organizationId: orgId,
        adminId: request.admin.adminId,
        changes: body.data,
      })))
    })

    app.delete('/organizations/:orgId/wallets/:id', async (request, reply) => {
      const { orgId, id } = request.params as { orgId: string; id: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      await deleteWallet.run({ id, adminId: request.admin.adminId, organizationId: request.admin.organizationId! })
      reply.code(204).send()
    })
  }
}
