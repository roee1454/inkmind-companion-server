import { Controller, Get, NotFoundException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { Public } from '../common/auth/public.decorator.js';
import type { Env } from '../config/env.schema.js';

/** Paths the apps open as universal links / app links. Everything else on the host stays in the browser. */
const LINK_PATHS = ['/invite', '/invite/*', '/projects/*'];

/**
 * Association files that let iOS and Android open invite and project links inside the Companion app.
 * Served at the host root (outside `/v1`). Each answers 404 until its variables are set, so nothing
 * is advertised that is not configured. Not part of the API contract.
 */
@ApiExcludeController()
@Public()
@Controller('.well-known')
export class WellKnownController {
  constructor(private readonly config: ConfigService<Env, true>) {}

  @Get('apple-app-site-association')
  appleAppSiteAssociation() {
    const team = this.config.get('APPLE_TEAM_ID', { infer: true });
    const bundle = this.config.get('IOS_BUNDLE_ID', { infer: true });
    if (!team || !bundle) throw new NotFoundException();
    return {
      applinks: {
        details: [
          {
            appIDs: [`${team}.${bundle}`],
            components: LINK_PATHS.map((path) => ({ '/': path })),
          },
        ],
      },
      // Lets the app use passkeys for this host (the RP ID). iOS also needs the Associated Domains entitlement.
      webcredentials: { apps: [`${team}.${bundle}`] },
    };
  }

  @Get('assetlinks.json')
  assetLinks() {
    const pkg = this.config.get('ANDROID_PACKAGE', { infer: true });
    const fingerprints = (
      this.config.get('ANDROID_CERT_SHA256', { infer: true }) ?? ''
    )
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);
    if (!pkg || fingerprints.length === 0) throw new NotFoundException();
    return [
      {
        // handle_all_urls opens links in the app; get_login_creds lets the app use this host's passkeys.
        relation: [
          'delegate_permission/common.handle_all_urls',
          'delegate_permission/common.get_login_creds',
        ],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ];
  }
}
