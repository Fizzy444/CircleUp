# CircleUp Rules Catalog

Precedence order: **Organization override (`org`)** → **Region override (`region`)** → **Global override (`global`)** → **Code defaults (`packages/shared/rules.js`)**.

| Rule Key | Type | Default | Enforced At |
| --- | --- | --- | --- |
| `group.min_size` | integer (>= 1) | `2` | `GET /groups/:id` (`draft` flag) |
| `group.max_size` | integer (>= min) | `50` | `POST /groups/:id/invites`, `POST /invites/:token/accept` |
| `age.min_register` | integer (>= 0) | `13` | `POST /auth/register` |
| `age.max_register` | integer (>= min) | `120` | `POST /auth/register` |
| `age.min_join_group` | integer (>= 0) | `13` | `POST /groups`, `POST /invites/:token/accept` |
| `age.max_join_group` | integer (>= min) | `120` | `POST /groups`, `POST /invites/:token/accept` |
| `feature.location_enabled` | boolean | `true` | `GET/POST /groups/:id/locations*`, WS `location:update` |
| `feature.images_enabled` | boolean | `true` | `POST /groups/:id/photos/presign`, `PUT .../upload`, `POST .../confirm` |
| `feature.expenses_enabled` | boolean | `true` | `POST /groups/:id/expenses`, `POST /groups/:id/settlements` |
| `feature.calls_enabled` | boolean | `true` | `POST /groups/:id/calls`, `POST /groups/:id/calls/:cid/join` |
| `media.max_image_bytes` | integer (>= 1) | `10000000` | `POST /groups/:id/photos/presign`, `POST /groups/:id/photos/confirm` |
| `media.max_group_storage_bytes` | integer (>= 1) | `1000000000` | `POST /groups/:id/photos/presign`, `POST /groups/:id/photos/confirm` |
| `call.max_participants` | integer (>= 1) | `8` | `POST /groups/:id/calls`, `POST /groups/:id/calls/:cid/join` |
| `call.max_duration_sec` | integer (>= 1) | `3600` | `POST /groups/:id/calls`, `reconcileExpiredCalls()` |
