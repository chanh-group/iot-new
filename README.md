# iot-new

Backend uses Bun, Elysia, PostgreSQL, Drizzle and MQTT. HTTP API is mounted at `/api`; MQTT ACL per user/node is **not implemented**.

## Local setup

Requires Bun and Docker Compose v2. Copy the local-only example and replace every placeholder with unique secrets:

```sh
cp env.example .env
openssl rand -hex 24
```

Use separate values for `POSTGRES_PASSWORD`, `MQTT_PASSWORD`, and `ADMIN_PASSWORD`; keep the password in `DATABASE_URL` in sync with `POSTGRES_PASSWORD` (hex avoids URL-encoding issues). `.env` is ignored by Git.

From the parent `docker/` directory, start PostgreSQL, Mosquitto, the API and the admin web together:

```sh
docker compose --env-file iot-new/.env up -d --build
docker compose --env-file iot-new/.env ps
```

Compose runs migrations before starting the API. The web is available at `http://localhost:8080`, and the API at `http://localhost:3000`. Other LAN devices can use the host's LAN IP. Compose constructs the container database URL from `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB`; use URL-safe credentials such as the recommended hex strings. The `DATABASE_URL` and `MQTT_URL` in `iot-new/.env` remain for running the backend directly on the host.

PostgreSQL is bound to loopback (`localhost:5432`); Mosquitto listens on all IPv4 interfaces (`0.0.0.0:1883`) so an ESP32 on the LAN can connect using the broker host's LAN IP. The development Mosquitto account has `readwrite #` access; restrict network access with a firewall and do not expose it to untrusted networks or ship its credentials. No user/node MQTT ACL or per-client MQTT credentials are implemented.

## Database and server

The server reads `DATABASE_URL` and requires `ADMIN_USERNAME` and `ADMIN_PASSWORD`. On startup, it creates or synchronizes the single configured admin. The admin password is hashed with Argon2id; changing admin credentials invalidates existing admin sessions. User passwords are also Argon2id-hashed. Session tokens are random bearer tokens; only their SHA-256 hashes are stored, and sessions expire after 12 hours.

Migrations are checked in under `drizzle/` and run automatically in Compose. To run the API directly on the host instead, apply migrations and start it from `iot-new/`:

```sh
bunx drizzle-kit migrate
bun run dev
```

For schema changes, generate migrations with `DATABASE_URL` present. `drizzle.config.ts` requires the variable even when generating SQL, but generation itself does not connect to the database:

```sh
DATABASE_URL=postgres://generate:generate@localhost:5432/iot_new bunx drizzle-kit generate --name change
```

## HTTP API

Send authenticated requests with `Authorization: Bearer <access_token>`. Login returns `access_token`, `expires_at`, and a public user object. `POST /api/auth/logout` revokes the current token. Invalid/missing sessions return HTTP 401; a valid user calling an admin-only route receives HTTP 403.

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- Admin only: `GET/POST /api/users`, `PATCH /api/users/:id/password`, `PATCH /api/users/:id/active`
- Admin only: `GET/POST /api/nodes`, `PATCH /api/nodes/:id`. Create accepts `nodeId` (1–128 chars matching `[a-z0-9-]+`), `name`, and optional `description`; `nodeId` is unique and is the protocol/MQTT identifier. Invalid input returns HTTP 422; duplicate `nodeId` or `name` returns HTTP 409 (`{"error":"CONFLICT"}`). List and create responses include `nodeId`; existing UUID `id` remains the internal database identifier.
- Admin only: `GET /api/access/assignments`, `POST /api/access/users/:userId/nodes/:nodeId`, `DELETE /api/access/users/:userId/nodes/:nodeId`. Revoking access also invalidates all sessions for that user, requiring them to log in again.
- User only: `GET /api/access/me/nodes` returns only active nodes assigned to the authenticated user.
- User only: `GET /api/nodes/:nodeId/telemetry?from=<UTC>&to=<UTC>&limit=100` returns persisted telemetry for an assigned node, using an inclusive start and exclusive end. The current implementation accepts ranges within the last six months, at most one UTC calendar month from `from`, and at most 1000 records; the exact calendar-month policy remains to be confirmed.

## MQTT protocol status

The firmware contract is documented in `../../docs/PROTOCOL.md`. The backend subscribes to telemetry, alerts, presence, commands and responses using `MQTT_URL`, `MQTT_USERNAME` and `MQTT_PASSWORD`. It stores telemetry, alerts and presence, publishes commands and retained interval configuration, and records command/config acknowledgments. HTTP checks sessions and node access; MQTT broker authentication and topic ACL synchronization remain unresolved and are not claimed as complete.

A manual integration run with isolated PostgreSQL and Mosquitto and a mock MQTT firmware verified admin creation of a user and node, access assignment, user login, telemetry/presence/alert ingestion and HTTP queries, and HTTP `ping`/interval configuration followed by MQTT acknowledgments recorded as `applied`. This did not exercise the admin UI, real firmware, offline/LWT, direct app commands or per-user/node MQTT ACLs. The test broker allowed anonymous access on loopback; it did not validate broker authentication.

Known limitations:

- Response validation does not fully validate acknowledgment state or errors, or verify that the acknowledged command matches the recorded command.
- Presence `uptimeMs` is stored in a PostgreSQL `integer`, which can overflow after approximately 24.8 days of uptime.

## Local service lifecycle

From `docker/`:

```sh
docker compose --env-file iot-new/.env down       # stop and preserve local data
docker compose --env-file iot-new/.env down -v    # also permanently delete local volumes
```

PostgreSQL applies `POSTGRES_PASSWORD` only when the data volume is first initialized. Changing it later requires a database role update or deleting the PostgreSQL volume.
