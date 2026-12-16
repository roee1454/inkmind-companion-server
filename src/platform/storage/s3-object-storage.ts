import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import {
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  ObjectStorage,
} from './object-storage.js';

/** Any S3-compatible service; RustFS in development and on Dokploy. */
@Injectable()
export class S3ObjectStorage extends ObjectStorage implements OnModuleInit {
  private readonly logger = new Logger(S3ObjectStorage.name);
  private readonly client: S3Client;
  /** Signs links for the address clients use; the same client when that is the API's own address. */
  private readonly signer: S3Client;
  private readonly bucket: string;
  private readonly webOrigin: string | undefined;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.bucket = config.get('S3_BUCKET', { infer: true });
    this.webOrigin = config.get('WEB_ORIGIN', { infer: true });
    const options = {
      region: config.get('S3_REGION', { infer: true }),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY', { infer: true }),
        secretAccessKey: config.get('S3_SECRET_KEY', { infer: true }),
      },
    };
    this.client = new S3Client({
      ...options,
      endpoint: config.get('S3_ENDPOINT', { infer: true }),
    });
    const publicEndpoint = config.get('S3_PUBLIC_ENDPOINT', { infer: true });
    this.signer = publicEndpoint
      ? new S3Client({ ...options, endpoint: publicEndpoint })
      : this.client;
  }

  /**
   * Creates the bucket when it is missing, so a fresh store (local or newly deployed) needs no manual
   * step. A service that refuses the creation, or is down, only produces a warning here.
   */
  async onModuleInit(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.client.send(
          new CreateBucketCommand({ Bucket: this.bucket }),
        );
        this.logger.log(`Created bucket "${this.bucket}"`);
      } catch (error) {
        // Storage being down must not stop the API from starting; uploads will fail with a clear error.
        this.logger.warn(
          `Object storage is not reachable: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
    }
    await this.allowWebApp();
  }

  /**
   * BC-069: the web app draws pictures from their signed links with `fetch`, which the browser allows only when
   * storage answers with CORS for the app's origin. Without it every picture in a conversation failed to load.
   * Written on every start, so a new bucket or a changed origin needs no manual step.
   */
  private async allowWebApp(): Promise<void> {
    if (!this.webOrigin) return;
    try {
      await this.client.send(
        new PutBucketCorsCommand({
          Bucket: this.bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: [this.webOrigin],
                AllowedMethods: ['GET', 'HEAD'],
                AllowedHeaders: ['*'],
                ExposeHeaders: ['Content-Length', 'Content-Type', 'Content-Disposition', 'ETag'],
                MaxAgeSeconds: 86400,
              },
            ],
          },
        }),
      );
    } catch (error) {
      this.logger.warn(
        `Could not set CORS on the bucket; the web app may not show pictures: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async get(
    key: string,
  ): Promise<{ body: Buffer; contentType: string } | null> {
    try {
      const object = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!object.Body) return null;
      return {
        body: Buffer.from(await object.Body.transformToByteArray()),
        contentType: object.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      if (error instanceof NoSuchKey) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  /**
   * Signed at the start of the current window and valid for two, so the same key gives the same link for
   * a whole window and every link still has at least `ttlSeconds` to live. A link that changed on every
   * read made the apps download each picture again on every refresh.
   */
  signedUrl(
    key: string,
    ttlSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
    downloadAs?: string,
  ): Promise<string> {
    const windowMs = ttlSeconds * 1000;
    return getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(downloadAs ? { ResponseContentDisposition: attachment(downloadAs) } : {}),
      }),
      {
        expiresIn: 2 * ttlSeconds,
        signingDate: new Date(Math.floor(Date.now() / windowMs) * windowMs),
      },
    );
  }
}

/** `attachment` with the name in both forms: plain ASCII for old clients, UTF-8 (RFC 6266) for a Hebrew name. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
