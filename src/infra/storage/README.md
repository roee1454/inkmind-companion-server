# storage

`ObjectStorage` is the interface modules use (`put`, `delete`, `signedUrl`); `S3ObjectStorage` implements it for any S3-compatible service. Tests use `InMemoryObjectStorage`; one test (`test/s3-storage.e2e-spec.ts`, run with `RUN_S3_TESTS=1`) exercises the real client against the compose RustFS.

- Objects stay private. Modules return **signed links** (default one hour); clients refetch the record when a link expires. If mobile image caching suffers from changing links, keep content-hashed keys and move to a short-lived authenticated proxy route; the keys already allow that.
- `validateImageUpload` judges a file by its bytes (PNG, JPEG, WebP; up to 5 MB; SVG refused) and keys it `<prefix>/<sha256-prefix>.<ext>`, so the same image always lands on the same key.
- The bucket is created at startup if missing (every environment), so a fresh store needs no manual step. When clients reach storage at a different address than the API (private network name vs public HTTPS domain), set `S3_PUBLIC_ENDPOINT`: links are signed for that address.
- Production runs RustFS on Dokploy; see `docs/runbooks/dokploy-storage.md`.
- Used by: studio logo (`logos/`), staff avatars (`avatars/`). WhatsApp media joins in P4.
