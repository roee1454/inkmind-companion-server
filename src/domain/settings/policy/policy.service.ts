import { Injectable } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { Settings } from '../../../generated/prisma/client.js';
import { SettingsService } from '../settings.service.js';
import type {
  PolicySettingsDto,
  UpdatePolicySettingsDto,
} from './policy.dto.js';

/** Studio policy: payment, deposit, cancellation and the health declaration. */
@Injectable()
export class PolicyService {
  constructor(private readonly settings: SettingsService) {}

  async get(): Promise<PolicySettingsDto> {
    return toDto(await this.settings.get());
  }

  async update(dto: UpdatePolicySettingsDto): Promise<PolicySettingsDto> {
    const current = await this.settings.get();
    const depositRequired = dto.depositRequired ?? current.depositRequired;
    const depositAmount =
      dto.depositAmount === undefined
        ? current.depositAmount
        : dto.depositAmount;
    // Checked on the merged result, so turning the deposit on without an amount fails however the request is split.
    if (
      depositRequired &&
      !(typeof depositAmount === 'number' && depositAmount > 0)
    ) {
      throw domainError(
        400,
        'deposit_amount_required',
        'נא להזין סכום מקדמה תקין (גדול מ-0).',
      );
    }
    const row = await this.settings.update({
      paymentInstructions:
        dto.paymentInstructions === undefined
          ? undefined
          : dto.paymentInstructions || null,
      googleReviewLink: dto.reviewLink,
      cancellationCutoffHours: dto.cancellationCutoffHours,
      healthDeclarationFormUrl: dto.healthDeclarationFormUrl,
      healthDeclarationValidityMonths: dto.healthDeclarationValidityMonths,
      depositRequired: dto.depositRequired,
      depositAmount: dto.depositAmount,
    });
    return toDto(row);
  }
}

const toDto = (row: Settings): PolicySettingsDto => ({
  paymentInstructions: row.paymentInstructions,
  reviewLink: row.googleReviewLink,
  cancellationCutoffHours: row.cancellationCutoffHours,
  healthDeclarationFormUrl: row.healthDeclarationFormUrl,
  healthDeclarationValidityMonths: row.healthDeclarationValidityMonths,
  depositRequired: row.depositRequired,
  depositAmount: row.depositAmount,
});
