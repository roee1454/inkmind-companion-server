# notifications (domain, T1)

> Tell staff something happened: the in-app notification and the push to their devices.

**Owns:** `Notification`, `DeviceToken`  
**Built from:** `modules/notifications` + `modules/devices`

## Today

- Files / lines / spec files: **10 / 658 / 2** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: none
- Writes into tables it does not own: none
- Reads of other modules' tables: 0
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- `notifications.*` unchanged
- `devices.controller/service/dto` and `push.service` become files of this module (routes unchanged)
- `web-push.sender.ts` becomes `integrations/web-push/web-push.client.ts`

## Moves and deletions

| Item | Type |
|---|---|
| `devices` module folded in; its module file is deleted | preserving |
| The web-push sender (a vendor client) moves to `integrations/` | preserving |

## Behavior changes

BC-098, BC-110, BC-165

## Done, and what differs from the plan above

- `devices` is folded in: `devices.module.ts` is deleted, its controller, service and `push.service` live here, and `WebPushClient` is provided by this module.
- BC-110: `audience/` decides who a notification concerns (`NotificationAudienceService.concerns`, from reads of customers, appointments, booking requests, projects and staff) and who it reaches (`reaches` and `reachesFilter` in `audience.rules.ts`, one rule for the list and for the push). The member's choice is two columns of `Staff`, written by the `staff` module.

## Layout

```
notifications/   module, service, controller, dto, rules, push.service
  audience/      audience.rules, audience.service
  devices/       devices.controller, devices.dto, devices.service
```
