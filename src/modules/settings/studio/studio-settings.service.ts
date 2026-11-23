import { Injectable } from '@nestjs/common';
import { ObjectStorage } from '../../../infra/storage/object-storage.js';
import { validateImageUpload } from '../../../infra/storage/image-upload.js';
import type { Settings } from '../../../generated/prisma/client.js';
import { SettingsService } from '../settings.service.js';
import type {
  StudioSettingsDto,
  UpdateStudioSettingsDto,
} from './studio.dto.js';

@Injectable()
export class StudioSettingsService {
  constructor(
    private readonly settings: SettingsService,
    private readonly storage: ObjectStorage,
  ) {}

  async get(): Promise<StudioSettingsDto> {
    return this.toDto(await this.settings.get());
  }

  async update(dto: UpdateStudioSettingsDto): Promise<StudioSettingsDto> {
    return this.toDto(
      await this.settings.update({
        studioName: dto.studioName,
        locationText: dto.locationText,
        piercingReferral: dto.piercingReferral,
      }),
    );
  }

  /** Stores the logo under a content-hashed key and removes the previous file once the new one is saved. */
  async setLogo(
    file: { buffer: Buffer } | undefined,
  ): Promise<StudioSettingsDto> {
    const image = await validateImageUpload(file, 'logos');
    const before = await this.settings.get();
    await this.storage.put(image.key, image.buffer, image.contentType);
    const row = await this.settings.update({ logoKey: image.key });
    if (before.logoKey && before.logoKey !== image.key)
      await this.storage.delete(before.logoKey).catch(() => undefined);
    return this.toDto(row);
  }

  async removeLogo(): Promise<StudioSettingsDto> {
    const before = await this.settings.get();
    const row = await this.settings.update({ logoKey: null });
    if (before.logoKey)
      await this.storage.delete(before.logoKey).catch(() => undefined);
    return this.toDto(row);
  }

  private async toDto(row: Settings): Promise<StudioSettingsDto> {
    return {
      studioName: row.studioName,
      timezone: row.timezone,
      currency: row.currency,
      logoUrl: row.logoKey ? await this.storage.signedUrl(row.logoKey) : null,
      onboardingCompleted: row.onboardingCompleted,
      locationText: row.locationText,
      piercingReferral: row.piercingReferral,
    };
  }
}
