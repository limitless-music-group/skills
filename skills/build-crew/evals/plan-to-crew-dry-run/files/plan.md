# Notification preferences

## Context

Members need to choose which emails they receive (billing, invitations, product updates) per organization.

## Tables (packages/db)

- `notification_preferences`: `user_id`, `organization_id`, `channel` (`email`), `topic` (`billing` | `invitations` | `product_updates`), `enabled` boolean, `updated_at`. Unique on (user, org, channel, topic).

## Service (packages/notifications)

- `NotificationPreferences` service: `forMember(user, org)`, `set(user, org, topic, enabled)`; a database-backed implementation and an in-memory implementation for tests.
- Default: every topic enabled when no row exists.

## API (packages/api)

- `GET /v1/me/notification-preferences`, `PUT /v1/me/notification-preferences/:topic`.
- Only the member themself may read or change their preferences.

## Client + app

- `packages/web-client/src/notifications/`: typed calls and the response DTO.
- `apps/web` settings page section with one toggle per topic, with its loading, saving and failure states modelled explicitly.

## Verification

- Service tests on both implementations, API tests (own vs other member), client DTO test, settings section test.
