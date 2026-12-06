import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import type { CustomerSearchResult } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

export interface SearchCustomersDto {
  staffAdminId: string
  query: string
}

const MIN_QUERY_LENGTH = 2
const MAX_RESULTS = 20

export class SearchCustomersUseCase implements UseCase<SearchCustomersDto, CustomerSearchResult[]> {
  constructor(private readonly _supportRepo: SupportRepository) {}

  async run(dto: SearchCustomersDto): Promise<CustomerSearchResult[]> {
    const staff = await this._supportRepo.findActiveStaff(dto.staffAdminId)
    if (!staff) throw new AppError('NOT_PLATFORM_STAFF', 'Only Tribo staff can search customers', 403)

    const query = dto.query.trim()
    if (query.length < MIN_QUERY_LENGTH) return []

    return this._supportRepo.searchCustomers(query, MAX_RESULTS)
  }
}
