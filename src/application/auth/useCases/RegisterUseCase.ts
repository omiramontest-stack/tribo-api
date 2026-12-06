import bcrypt from 'bcryptjs'
import type { AuthRepository } from '../../../domain/auth/repository/AuthRepository.js'
import type { Admin } from '../../../domain/auth/entities/Admin.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

const BCRYPT_ROUNDS = 10

export interface RegisterDto {
  email: string
  password: string
  /** Versión de Términos/Aviso de Privacidad que el usuario aceptó en el formulario. */
  acceptedLegalVersion?: string
}

export class RegisterUseCase implements UseCase<RegisterDto, Admin> {
  constructor(private readonly _authRepository: AuthRepository) {}

  async run(dto: RegisterDto): Promise<Admin> {
    const existing = await this._authRepository.findByEmail(dto.email)
    if (existing) throw new AppError('EMAIL_TAKEN', 'Email already in use', 409)

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS)
    return this._authRepository.create({
      email: dto.email,
      passwordHash,
      legalAcceptance: dto.acceptedLegalVersion
        ? { version: dto.acceptedLegalVersion, acceptedAt: new Date() }
        : undefined,
    })
  }
}
