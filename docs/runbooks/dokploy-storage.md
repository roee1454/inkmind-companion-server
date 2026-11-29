# Object storage on Dokploy (RustFS)

> **Update 2026-11-29.** Production and the Dokploy development environment use a **managed S3-compatible service** (Cloudflare R2,
> Backblaze B2 or Hetzner Object Storage) instead of the self-hosted RustFS described below: no extra service or public `files.`
> domain, no code change (only the `S3_*` variables), and the files already live off the VPS, which settles the backup gap this page
> warns about. RustFS stays in `docker-compose.yml` and CI, where it is what the tests run against. Everything below still applies
> if the studio ever self-hosts again. See `dokploy-deploy.md`.

Decision (2026-11-22): the studio hosts its own S3-compatible storage on the Dokploy VPS, using **RustFS** (Apache 2.0, 1.0 GA since September 2026). Tested with this server at version **1.0.6**: put, delete, signed GET links, bucket creation. It is also what development and CI run, so what the tests exercise is what production runs. MinIO is not an option: it no longer publishes container images. SeaweedFS was evaluated as the alternative (mature, but needs a mounted credentials file and has an unauthenticated filer port to keep unexposed).

## Deploy

A Dokploy "Compose" service next to the API:

```yaml
services:
  s3:
    image: rustfs/rustfs:1.0.6   # the tested tag; do not use latest
    restart: unless-stopped
    environment:
      RUSTFS_ACCESS_KEY: ${S3_ACCESS_KEY}
      RUSTFS_SECRET_KEY: ${S3_SECRET_KEY}
      RUSTFS_VOLUMES: /data
      RUSTFS_ADDRESS: ':9000'
      RUSTFS_CONSOLE_ENABLE: 'false'
    volumes:
      - s3-data:/data
volumes:
  s3-data:
```

- **Always set the credentials.** Without them RustFS starts with a built-in default credential. Generate them with `openssl rand -hex 16` (access key) and `openssl rand -hex 32` (secret), and set them as Dokploy environment variables.
- **Expose only the S3 port (9000)**, through a domain such as `files.<domain>` with HTTPS (Traefik). Keep the console off in production (`RUSTFS_CONSOLE_ENABLE=false`); if you need it, reach it through an SSH tunnel rather than a public domain.
- **API variables:** `S3_ENDPOINT=http://s3:9000` (private network name) and `S3_PUBLIC_ENDPOINT=https://files.<domain>` (what apps download from), plus `S3_BUCKET`, `S3_REGION` (any value, e.g. `us-east-1`), `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE=true`. The API creates the bucket on first start.
- **Why two endpoints:** download links are signed for the address the app uses. A link signed for `http://s3:9000` would not work on a phone.
- **Single node only.** One container is all this studio needs. Do not enable distributed mode.

## Backups (do not skip)

Files (today avatars and the logo, from P4 also customer photos and health-declaration material) live on a Docker volume on the same VPS. Dokploy's database backups do not cover them, and a backup stored on the same machine does not survive losing it.

- Back up the bucket to a different provider on a schedule (for example `rclone sync` to a Hetzner Storage Box or Backblaze B2, run as a Dokploy scheduled job), and keep at least one restore test in the cutover checklist (migration plan §11).
- The same off-box target can receive the Postgres dumps Dokploy makes (§3.1), so one external account covers both.

## Capacity and upgrades
- Small studio, small files: a few GB is plenty. Watch the volume's disk use from Dokploy; WhatsApp media (P4) is the first thing that grows.
- Upgrade by changing the pinned tag and redeploying. First run the storage test against the new version (`RUN_S3_TESTS=1 pnpm vitest run --config vitest.config.e2e.ts test/s3-storage.e2e-spec.ts` with that tag in `docker-compose.yml`).
