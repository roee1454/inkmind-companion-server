import { Injectable } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { Settings } from '../../../generated/prisma/client.js';
import { SettingsService } from '../settings.service.js';
import type {
  ProjectPolicySettingsDto,
  UpdateProjectPolicySettingsDto,
} from './project-policy.dto.js';
import {
  resolveProjectPolicy,
  validateProjectPolicy,
  type ProjectPolicy,
} from './project-policy.rules.js';

@Injectable()
export class ProjectPolicyService {
  constructor(private readonly settings: SettingsService) {}

  async get(): Promise<ProjectPolicySettingsDto> {
    return toDto(await this.settings.get());
  }

  /** The policy with defaults applied, for server code (lifecycle jobs, bot tools). */
  async resolved(): Promise<ProjectPolicy> {
    return resolveProjectPolicy(await this.get());
  }

  async update(
    dto: UpdateProjectPolicySettingsDto,
  ): Promise<ProjectPolicySettingsDto> {
    const merged: ProjectPolicySettingsDto = {
      ...toDto(await this.settings.get()),
      ...stripUndefined(dto),
    };
    const problem = validateProjectPolicy(merged);
    if (problem) throw domainError(400, 'touch_up_days_required', problem);
    return toDto(await this.settings.update(merged));
  }
}

const stripUndefined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>;

const toDto = (row: Settings): ProjectPolicySettingsDto => ({
  touchUpPolicy: row.touchUpPolicy,
  touchUpFreeDays: row.touchUpFreeDays,
  depositApplication: row.depositApplication,
  depositPerSession: row.depositPerSession,
  healingPeriodDays: row.healingPeriodDays,
  consultationFollowupDays: row.consultationFollowupDays,
  consultationLostAfterDays: row.consultationLostAfterDays,
  inquiryLostAfterDays: row.inquiryLostAfterDays,
  dormantAfterMonths: row.dormantAfterMonths,
  postProjectFeedback: row.postProjectFeedback,
  easyReviewLink: row.easyReviewLink,
});
