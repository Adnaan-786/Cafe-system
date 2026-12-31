# Hosting the ordering gateway

How to run the gateway for others: the hosted instance that Dawn Cafe System points at by default, a paid
tier, and a copy that someone hosts for themselves. The wire contract is the
[gateway protocol](../reference/gateway-protocol.md); what the POS does is in
[Cloud integrations](../architecture/cloud-integrations.md#ordering-gateway). The package is
[`gateway/`](../../gateway/README.md), MIT licensed, and not part of the desktop app.

## What runs where

| Host | Runs | Notes |
| --- | --- | --- |
| `cafe-system-upwc.onrender.com` | The gateway: POS connections, enrollment, store pages and relay. | Dawn Cafe System's default address, `DEFAULT_GATEWAY_URL` in `shared/gateway-protocol.ts`. An owner can enter another public HTTPS address in Settings → Online ordering. |
| `gateway.example.com` | An example self-hosted gateway address. | Use a domain you control when hosting your own gateway. |

The POS keeps orders and its SQLite database on the store computer. The gateway keeps
`stores.json` (domains, credential hashes and plans), pending payment webhooks and 48-hour checkout
references on disk. Use a persistent data directory and back up its registry. Checkout references
hold the order token and request fingerprint so a customer retry after a restart uses the same
POS order. When the POS reconnects it sends its menu and recent order statuses again.

With `GATEWAY_DATABASE_URL`, the registry, pending webhooks and checkout references live in external
PostgreSQL instead of local files.

## Plans

| | Free | Paid |
| --- | --- | --- |
| How it starts | The owner enrolls with no setup code (open enrollment). | Enrolled with the operator's setup code, or moved by the operator. |
| Address | A free name under `GATEWAY_FREE_DOMAIN`, or their own domain with DNS records. | Their own domain, or a free name. |
| Orders | `GATEWAY_FREE_ORDERS_PER_HOUR` for the whole store (60 by default). | The per-address limits only. |
| Requests | `GATEWAY_FREE_REQUESTS_PER_MINUTE` for the whole store (600 by default). | The per-address limits only. |
| Integration API relay | Off. | On when the owner allows it. |

An open enrollment cannot replace any active enrollment (unverified free claims expire after
24 hours); only the setup code can. See
[Enrollment and credential](../reference/gateway-protocol.md#enrollment-and-credential). A free
store is moved to paid with the admin API; a store saved before plans existed is paid.

```sh
# List stores (no secrets in the answer)
curl -H "Authorization: Bearer $GATEWAY_ADMIN_TOKEN" https://gateway.example.com/v1/admin/stores
# Move a store to the paid plan
curl -X PUT -H "Authorization: Bearer $GATEWAY_ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"domain":"mycafe.order.example.com","plan":"paid"}' https://gateway.example.com/v1/admin/plan
```

Create a database-backed admin account in an interactive terminal after setting
`GATEWAY_DATABASE_URL` to the gateway's Neon connection URL:

```sh
cd gateway
npm run admin:create-user -- you@example.com
```

The command prompts for a password without echoing it and stores a scrypt hash. Open
`https://gateway.example.com/admin` and sign in with that email and password. The eight-hour
session token stays only in the current tab's memory. `GATEWAY_ADMIN_TOKEN` remains an optional
emergency credential. Set each café's monthly
price, paid-through date, grace period, and included features. Record a received payment in the
finance ledger and set its new paid-through date in the same form. Expenses, refunds, and assessed
penalties are separate ledger entries. The gateway records these amounts but does not collect money
automatically. If configured, `GATEWAY_ADMIN_TOKEN` and `GATEWAY_ENROLLMENT_TOKEN` are different secrets, at least
24 characters each. Use durable `GATEWAY_DATABASE_URL` storage for the registry, ledger, and admin accounts on an
ephemeral host.

## Settings for a self-hosted example

```sh
GATEWAY_HOST=gateway.example.com
GATEWAY_BIND=127.0.0.1
GATEWAY_PORT=8787
GATEWAY_DATA_DIR=/var/lib/flocafe-gateway
GATEWAY_TRUST_PROXY=true
GATEWAY_ENROLLMENT_TOKEN=...   # the operator's setup code, for paid and custom-domain stores
GATEWAY_TLS_ASK_KEY=...        # shared with the proxy
GATEWAY_ADMIN_TOKEN=...        # for billing
GATEWAY_OPEN_ENROLLMENT=true
GATEWAY_FREE_DOMAIN=order.example.com
GATEWAY_MAX_FREE_STORES=5000
```

The full list is in the [gateway README](../../gateway/README.md#run-it).

## DNS and certificates

1. `gateway.example.com` points at the server.
2. `*.order.example.com` is a CNAME to `gateway.example.com`.
3. The proxy asks the gateway before it issues a certificate for any name
   (`GET /v1/tls/allow`, authenticated with `GATEWAY_TLS_ASK_KEY`). The gateway agrees only for its own
   host and for names it has verified, so the proxy cannot be made to issue certificates for strangers.
   See [`Caddyfile.example`](../../gateway/Caddyfile.example).
4. A store with its own domain creates the CNAME and TXT record that the POS shows, then chooses Verify.

## Running it

- One process holds every connection, so it runs on one machine. Restarting it drops the connections
  and the POS computers reconnect with exponential backoff; the public pages show the last menu from
  the next connection on, so restart outside service hours.
- Rate limits, order tracking and the photo cache are in memory and reset on restart.
- Logs are one JSON line per error and carry no credentials, tokens or customer data. Do not add the
  request URL to them: a table code and an order tracking token are in the path.
- Put nothing else on the gateway's port. Management paths exist only on `GATEWAY_HOST`.
- Update by `git pull`, `npm ci` and `npm run build` in `gateway/`, then restart the service.

## Hosting it yourself

Leave `GATEWAY_OPEN_ENROLLMENT` unset, set the setup code, and give it only to the people who may use
your gateway. Every store you enroll is paid. They enter your address in Settings → Online ordering
instead of the default.

## Render Free with external PostgreSQL

Create a **Web Service** manually in Render. Deploy only `gateway/`; the desktop app, its local API,
KDS and demo server remain on the café computer. The gateway needs the repository's `shared/` code
at build time, so leave Render's **Root Directory** empty. The gateway creates its PostgreSQL tables
at startup.

1. Create an external PostgreSQL database, such as [Neon Free](https://neon.com/docs/introduction/plans).
   In Neon's **Connect** panel, turn **Connection pooling** off and copy the direct TLS connection
   string ([Neon connection guide](https://neon.com/docs/connect/connection-pooling)). This database
   stores gateway enrollment and pending webhooks, not café orders. Keep the string secret.
2. In Render, choose **New → Web Service**, connect this repository and select `main`. Set the runtime
   to **Node**, the instance type to **Free**, and the root directory to the repository root (blank).
   Use these commands and health check:

   | Setting | Value |
   | --- | --- |
   | Build Command | `cd gateway && npm ci && npm run build` |
   | Start Command | `cd gateway && npm start` |
   | Health Check Path | `/healthz` |

3. Before deploying, add the following variables in Render's **Environment** page. Generate the
   setup code with `openssl rand -hex 24`. Render provides `PORT` and `RENDER_EXTERNAL_HOSTNAME`; do
   not set `GATEWAY_PORT` or `GATEWAY_HOST` for its default `onrender.com` address.

   | Key | Value |
   | --- | --- |
   | `NODE_VERSION` | `22.22.0` |
   | `GATEWAY_BIND` | `0.0.0.0` |
   | `GATEWAY_TRUST_PROXY` | `true` |
   | `GATEWAY_REQUIRE_DATABASE` | `true` |
   | `GATEWAY_DATABASE_URL` | The direct TLS PostgreSQL connection string from step 1 |
   | `GATEWAY_ENROLLMENT_TOKEN` | The random setup code |
   | `GATEWAY_SINGLE_STORE` | `true` to use this Render URL as one café's ordering page |

   Render can also **Import from .env** on that page. If using this option, create the `.env` file
   locally with the keys above, replace the two secret values, import it, and keep it out of Git.
   The repository ignores `.env` files; no `.env` file is required at runtime on Render.
4. Deploy and wait for `https://<service>.onrender.com/healthz` to return `{"ok":true}`. For a
   one-café setup with `GATEWAY_SINGLE_STORE=true`, enter `https://<service>.onrender.com` in the
   POS under Settings → Online ordering. Leave **Domain** blank, enter the setup code, and choose
   **Connect**. The same Render URL then serves the customer menu. Keep the POS running to receive
   real orders. No custom domain or DNS records are needed. Before a café is enrolled, the root
   shows gateway status instead of a menu.
5. If you later use a customer's `order.example.com`, add that exact domain to the Render web service. Create the
   CNAME and `_flo-verify` TXT records shown by the POS. Verify the custom domain in Render and wait
   for its certificate, then choose **Verify** in the POS. Render must route the domain before the
   gateway's own DNS and TLS checks can succeed.
6. Submit a real test order from the ordering URL while the POS is online. Confirm it appears in the
   POS and survives a gateway redeploy. Keep online payments off until their provider credentials
   and webhook delivery have been tested with that provider.

An external uptime monitor may request `/healthz` to reduce idle spin-downs. It cannot prevent
Render from restarting a Free service or make its local files durable; the POS reconnects after a
restart and PostgreSQL retains enrollment and queued webhooks. Render describes Free services as
unsuitable for production. Use this setup for a supervised seller demonstration, not unattended
customer ordering.

## Before you open it to the public

- The free plan limits are per store, not per customer; tune them against your server.
- Decide who answers for the content of free stores' pages: the pages show only what the owner's POS
  sent, and owners can be disconnected with `DELETE /v1/pos/enrollment` by their credential or by
  removing the record from `stores.json` with the service stopped.
- FloAdmin's own pairing, relay and store pages are not served from here. Anything FloAdmin still
  needs from a gateway store (its online status and plan) comes from the admin API.
