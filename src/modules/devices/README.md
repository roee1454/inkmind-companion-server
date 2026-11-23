# devices

Push notification devices (`/devices`) and delivery. Owns table `device_tokens` (was `push_subscriptions`).

- **Register** (`POST /devices`): `{platform, token, p256dh?, auth?, userAgent?}`. For `web_push` the token is the subscription endpoint and both keys are required; `apns` and `fcm` take a bare token. Registering a token that exists moves it to the caller and refreshes its keys. Members unregister their own devices by id (`DELETE /devices/:id`). `GET /devices/vapid-key` gives the browser the public key (null when not configured); `POST /devices/test` pushes to the caller's devices.
- **Delivery** (`PushService.broadcast`): to one member or everyone. Web Push uses VAPID (`web-push`, 24-hour window, high urgency); a subscription the push service answers 404 or 410 for is deleted. **APNs and FCM devices are stored but skipped** (counted as `skipped`) until the native apps exist: they need an Apple developer account and a Firebase project. A push never throws.
- **Configuration:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (generate with `npx web-push generate-vapid-keys`). Without the key pair, web push is skipped silently. Keep the existing keys when migrating, or every browser must resubscribe.
