import { randomUUID } from 'crypto'
import type { WalletRepository } from '../../../domain/wallet/repository/WalletRepository.js'
import type { PassRepository } from '../../../domain/pass/repository/PassRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { CashbackTransactionRepository } from '../../../domain/cashback/repository/CashbackTransactionRepository.js'
import type { PassEventRepository } from '../../../domain/analytics/repository/PassEventRepository.js'
import type { EffectiveWalletResolver } from '../../wallet/services/EffectiveWalletResolver.js'
import type { BrandingResolver } from '../../branding/BrandingResolver.js'
import type { UseCase } from '../../common/UseCase.js'
import type { UpdatePassDataDto } from '../dto/UpdatePassDataDto.js'
import type { PassWithWallet } from './GetPassByTokenUseCase.js'
import type { Pass } from '../../../domain/pass/entities/Pass.js'
import type { Wallet } from '../../../domain/wallet/entities/Wallet.js'
import type { PassData, StampsData, MembershipData, PointsData, CashbackData, BundleData, GiftCardData, CouponData } from '../../../domain/pass/entities/PassData.js'
import { passTierLevel } from '../../../domain/pass/entities/PassData.js'
import type { PassStatus } from '../../../domain/pass/entities/Pass.js'
import type { StampsRules, MembershipRules, CashbackRules, CouponRules, PointsRules } from '../../../domain/wallet/entities/WalletRules.js'
import { AppError } from '../../common/AppError.js'
import { sendPassUpdateNotification } from '../../../infrastructure/apple/ApnsService.js'
import { updateGoogleWalletObject } from '../../../infrastructure/google/GoogleWalletService.js'
import type { PassEventType } from '../../../domain/analytics/entities/PassEvent.js'
import { extendExpiredPass, renewOnReload, type ExpiryExtension } from '../../../domain/pass/passExpiry.js'
import { VisitRuleError, purchaseAmountForVisit, stampsForScan } from '../../../domain/pass/visitRules.js'

function roundCents(value: number): number {
  return Math.round(value * 100) / 100
}

type ActionResult = {
  updatedData: PassData
  newStatus?: PassStatus
  eventType: PassEventType
  eventMetadata: Record<string, unknown>
}

export interface UpdatePassDataResult extends PassWithWallet {
  /** Presente cuando la visita reactivó un pase caducado (el panel lo avisa al negocio). */
  expiryExtended: ExpiryExtension | null
}

export class UpdatePassDataUseCase implements UseCase<UpdatePassDataDto, UpdatePassDataResult> {
  constructor(
    private readonly _walletRepository: WalletRepository,
    private readonly _passRepository: PassRepository,
    private readonly _orgRepository: OrganizationRepository,
    private readonly _cashbackTransactionRepository: CashbackTransactionRepository,
    private readonly _passEventRepository: PassEventRepository,
    private readonly _effectiveWalletResolver: EffectiveWalletResolver,
    private readonly _brandingResolver: BrandingResolver,
  ) {}

  async run(dto: UpdatePassDataDto): Promise<UpdatePassDataResult> {
    const pass = await this._passRepository.findByToken(dto.token)
    if (!pass) throw new AppError('PASS_NOT_FOUND', 'Pass not found', 404)

    const wallet = await this._walletRepository.findById(pass.walletId)
    if (!wallet) throw new AppError('WALLET_NOT_FOUND', 'Wallet not found', 404)

    await this.validateAccess(wallet, dto)

    // Wallet efectiva: si el pase subió de nivel, sus reglas (umbral de sellos) y su
    // diseño provienen del tier actual, no de la wallet base.
    const effectiveWallet = await this._effectiveWalletResolver.resolve(wallet, pass)

    // El monto se valida antes de aplicar la acción: si es obligatorio y falta, no se registra nada.
    const purchaseAmount = this.withVisitRules(() => purchaseAmountForVisit(dto.action, dto.purchaseAmount, wallet.settings))
    const result = await this.resolveAction(pass, effectiveWallet, dto)
    if (purchaseAmount !== null) result.eventMetadata = { ...result.eventMetadata, purchaseAmount }

    // La caducidad no es un impedimento: una visita sobre un pase de lealtad caducado
    // lo reactiva y una recarga de gift card reinicia su vigencia; queda registrado en el evento.
    const expiryExtended = this.resolveExpiryExtension(dto.action, result.updatedData, effectiveWallet.rules)
    if (expiryExtended) {
      result.updatedData = { ...result.updatedData, expiresAt: expiryExtended.expiresAt } as PassData
      result.eventMetadata = { ...result.eventMetadata, expiryExtended }
    }

    pass.data = result.updatedData
    if (result.newStatus) pass.status = result.newStatus

    const updated = await this._passRepository.update(pass)
    await this.dispatchUpdates(updated, effectiveWallet, dto, result)

    return { pass: updated, wallet: effectiveWallet, expiryExtended }
  }

  private resolveExpiryExtension(action: UpdatePassDataDto['action'], data: PassData, rules: Wallet['rules']): ExpiryExtension | null {
    return action === 'add_giftcard' ? renewOnReload(data, rules) : extendExpiredPass(data, rules)
  }

  private async validateAccess(wallet: Wallet, dto: UpdatePassDataDto): Promise<void> {
    if (wallet.organizationId !== dto.organizationId)
      throw new AppError('FORBIDDEN', 'This pass does not belong to your organization', 403)

    const isMember = await this._orgRepository.isMember(dto.adminId, dto.organizationId)
    if (!isMember)
      throw new AppError('FORBIDDEN', 'This pass does not belong to your organization', 403)
  }

  private async resolveAction(pass: Pass, wallet: Wallet, dto: UpdatePassDataDto): Promise<ActionResult> {
    const { action } = dto
    const data = pass.data

    if (action === 'add_stamp' && data.type === 'stamps') {
      const quantity = this.withVisitRules(() => stampsForScan(dto.amount, wallet.settings))
      return this.applyAddStamp(data, wallet.rules as StampsRules, quantity)
    }

    if (action === 'add_points' && data.type === 'points')
      return this.applyAddPoints(data, dto.amount ?? 1, wallet.rules as PointsRules)

    if (action === 'renew_membership' && data.type === 'membership')
      return this.applyRenewMembership(data, wallet.rules as MembershipRules)

    if (action === 'add_cashback' && data.type === 'cashback') {
      if (!dto.purchaseAmount || dto.purchaseAmount <= 0)
        throw new AppError('INVALID_INPUT', 'purchaseAmount is required and must be positive', 400)
      return this.applyAddCashback(data, wallet.rules as CashbackRules, pass.id, dto.purchaseAmount, dto.cashbackPercent, dto.description)
    }

    if (action === 'subtract_cashback' && data.type === 'cashback') {
      if (!dto.amount || dto.amount <= 0)
        throw new AppError('INVALID_INPUT', 'amount is required and must be positive', 400)
      return this.applySubtractCashback(data, pass.id, dto.amount, dto.description)
    }

    if (action === 'use_bundle' && data.type === 'bundle')
      return this.applyUseBundle(data)

    if (action === 'add_giftcard' && data.type === 'giftcard') {
      if (!dto.amount || dto.amount <= 0)
        throw new AppError('INVALID_INPUT', 'amount is required and must be positive', 400)
      return this.applyAddGiftcard(data, dto.amount)
    }

    if (action === 'subtract_giftcard' && data.type === 'giftcard') {
      if (!dto.amount || dto.amount <= 0)
        throw new AppError('INVALID_INPUT', 'amount is required and must be positive', 400)
      return this.applySubtractGiftcard(data, dto.amount)
    }

    if (action === 'redeem_coupon' && data.type === 'coupon')
      return this.applyRedeemCoupon(data, wallet.rules as CouponRules)

    throw new AppError('ACTION_MISMATCH', 'Action does not match pass type', 400)
  }

  private async dispatchUpdates(
    pass: Pass,
    wallet: Wallet,
    dto: UpdatePassDataDto,
    result: ActionResult,
  ): Promise<void> {
    const [pushTokens, branding] = await Promise.all([
      this._passRepository.findPushTokensByPassToken(pass.token),
      this._brandingResolver.resolve(dto.organizationId),
    ])
    await Promise.allSettled([
      sendPassUpdateNotification(pushTokens),
      updateGoogleWalletObject(wallet, pass, branding),
      this._passEventRepository.save({
        id: randomUUID(),
        organizationId: dto.organizationId,
        walletId: pass.walletId,
        passId: pass.id,
        type: result.eventType,
        tierLevel: passTierLevel(pass.data),
        metadata: result.eventMetadata,
        createdBy: dto.adminId,
        createdAt: new Date().toISOString(),
      }),
    ])
  }

  /** Traduce una regla de visita incumplida a un error HTTP 400 con su código. */
  private withVisitRules<T>(check: () => T): T {
    try {
      return check()
    } catch (e) {
      if (e instanceof VisitRuleError) throw new AppError(e.code, e.message, 400)
      throw e
    }
  }

  private applyAddStamp(data: StampsData, rules: StampsRules, quantity: number): ActionResult {
    // Nunca se pasa del total: los sellos sobrantes de un escaneo múltiple no se acumulan.
    const newStamps = Math.min(data.currentStamps + quantity, rules.totalStamps)
    const isComplete = newStamps >= rules.totalStamps
    // Al completar (8/8) solo marcamos el pase como `completed`; la redención
    // (stamp_redeemed) se contabiliza cuando el negocio reclama y reinicia el
    // pase vía /renew, para que el evento refleje el premio realmente entregado.
    return {
      updatedData: { ...data, currentStamps: newStamps },
      newStatus: isComplete ? 'completed' : undefined,
      eventType: 'stamp_added',
      eventMetadata: {
        currentStamps: newStamps,
        totalStamps: rules.totalStamps,
        completed: isComplete,
        quantity: newStamps - data.currentStamps,
      },
    }
  }

  private applyAddPoints(data: PointsData, amount: number, rules: PointsRules): ActionResult {
    const newPoints = data.currentPoints + amount
    const isComplete = newPoints >= rules.rewardThreshold
    return {
      updatedData: { ...data, currentPoints: newPoints },
      newStatus: isComplete ? 'completed' : undefined,
      eventType: 'points_added',
      eventMetadata: { amount, currentPoints: newPoints, rewardThreshold: rules.rewardThreshold },
    }
  }

  private applyRenewMembership(data: MembershipData, rules: MembershipRules): ActionResult {
    const expiresAt = rules.expiresInDays
      ? new Date(Date.now() + rules.expiresInDays * 86400000).toISOString()
      : null
    return {
      updatedData: { ...data, expiresAt },
      eventType: 'membership_renewed',
      eventMetadata: { expiresAt },
    }
  }

  private async applyAddCashback(
    data: CashbackData,
    rules: CashbackRules,
    passId: string,
    purchaseAmount: number,
    cashbackPercent?: number,
    description?: string | null,
  ): Promise<ActionResult> {
    const percent = cashbackPercent ?? rules.cashbackPercent
    const cashbackAmount = roundCents(purchaseAmount * percent / 100)
    const newBalance = roundCents(data.balance + cashbackAmount)

    await this._cashbackTransactionRepository.save({
      id: randomUUID(),
      passId,
      purchaseAmount,
      cashbackPercent: percent,
      cashbackAmount,
      description: description ?? null,
      createdAt: new Date().toISOString(),
    })

    return {
      updatedData: { ...data, balance: newBalance },
      eventType: 'cashback_added',
      eventMetadata: { purchaseAmount, cashbackPercent: percent, cashbackAmount, balance: newBalance },
    }
  }

  private async applySubtractCashback(
    data: CashbackData,
    passId: string,
    amount: number,
    description?: string | null,
  ): Promise<ActionResult> {
    if (amount > data.balance)
      throw new AppError('INSUFFICIENT_BALANCE', `Cannot redeem ${amount}, current balance is ${data.balance}`, 400)

    const redeemAmount = roundCents(amount)
    const newBalance = roundCents(data.balance - redeemAmount)

    await this._cashbackTransactionRepository.save({
      id: randomUUID(),
      passId,
      purchaseAmount: redeemAmount,
      cashbackPercent: 0,
      cashbackAmount: -redeemAmount,
      description: description ?? null,
      createdAt: new Date().toISOString(),
    })

    return {
      updatedData: { ...data, balance: newBalance },
      eventType: 'cashback_redeemed',
      eventMetadata: { amount: redeemAmount, balance: newBalance },
    }
  }

  private applyUseBundle(data: BundleData): ActionResult {
    if (data.remainingUses <= 0)
      throw new AppError('NO_USES_LEFT', 'No remaining uses on this bundle', 400)

    const newRemaining = data.remainingUses - 1
    const isComplete = newRemaining === 0
    return {
      updatedData: { ...data, remainingUses: newRemaining },
      newStatus: isComplete ? 'completed' : undefined,
      eventType: 'bundle_used',
      eventMetadata: { remainingUses: newRemaining },
    }
  }

  private applyAddGiftcard(data: GiftCardData, amount: number): ActionResult {
    const newBalance = roundCents(data.currentBalance + amount)
    return {
      updatedData: { ...data, currentBalance: newBalance },
      eventType: 'giftcard_credited',
      eventMetadata: { amount, currentBalance: newBalance },
    }
  }

  private applySubtractGiftcard(data: GiftCardData, amount: number): ActionResult {
    if (amount > data.currentBalance)
      throw new AppError('INSUFFICIENT_BALANCE', `Cannot redeem ${amount}, current balance is ${data.currentBalance}`, 400)

    const newBalance = roundCents(data.currentBalance - amount)
    return {
      updatedData: { ...data, currentBalance: newBalance },
      eventType: 'giftcard_redeemed',
      eventMetadata: { amount, currentBalance: newBalance },
    }
  }

  private applyRedeemCoupon(data: CouponData, rules: CouponRules): ActionResult {
    if (data.used)
      throw new AppError('COUPON_ALREADY_USED', 'This coupon has already been redeemed', 400)
    if (data.expiresAt && new Date(data.expiresAt) < new Date())
      throw new AppError('COUPON_EXPIRED', 'This coupon has expired', 400)

    const discountLabel = rules.discountType === 'percent'
      ? `${rules.discount}%`
      : `${rules.currency ?? ''} ${rules.discount}`

    return {
      updatedData: { ...data, used: true },
      eventType: 'coupon_redeemed',
      eventMetadata: { discountLabel },
    }
  }
}
