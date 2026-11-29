# WhatsApp (WAHA) — server setup

Zenith sends WhatsApp messages (POS receipts, KOT "order ready", POS credit reminders) through a
self-hosted [WAHA](https://waha.devlike.pro) gateway. Each business pairs its own number on
**Integrations → WhatsApp** by scanning a QR code; its WAHA session is `zenith-<organizationPartyId>`.

> **Risk the owner accepted:** WAHA drives WhatsApp Web, which is unofficial. WhatsApp can restrict or ban
> a number that sends unsolicited or bulk messages. Credit reminders only go to customers with consent
> recorded; keep it that way. Meta's official Cloud API is the no-ban alternative if this becomes a problem.

## 1. Run WAHA next to Moqui (owner only — needs SSH/Docker)

Add a service to the production compose file, on the same Docker network as Moqui and **not published**
to the internet:

```yaml
  waha:
    image: devlikeapro/waha:<pin-an-exact-tag>
    restart: unless-stopped
    environment:
      WAHA_API_KEY: <long random key>          # same value as ZENITH_WAHA_API_KEY below
    volumes:
      - waha-sessions:/app/.sessions            # keeps pairings across restarts
    # no "ports:" — only Moqui talks to it
```

## 2. Tell Moqui where it is

Set these on the Moqui container (environment, not in git):

| Variable | Example |
|---|---|
| `ZENITH_WAHA_URL` | `http://waha:3000` (no trailing slash) |
| `ZENITH_WAHA_API_KEY` | the `WAHA_API_KEY` value |

Without them, the WhatsApp page shows "gateway is not set up on the server", POS falls back to the old
`wa.me` link, and nothing is sent.

## 3. Per business (in the app)

Integrations → WhatsApp → **Connect WhatsApp** → scan the QR from the phone (WhatsApp → Linked devices)
→ tick what to send → **Save** → **Send test**. The page lists every message with its status.

Queued messages are sent right after the transaction commits; job `zenith_WhatsAppRetry` (every 5 min)
retries anything still queued, up to 3 tries, then marks it Failed.
The job is entity seed-data: on an existing database, load seed data on deploy (or create the
`zenith_WhatsAppRetry` ServiceJob) or retries won't run.

Only managers (ADMIN / ZENITH_ADMIN) can connect, disconnect or change WhatsApp settings. POS receipts are
built by the server from the saved bill and go only to the bill's customer phone, at most 3 times per bill.

**WAHA Core vs Plus.** Core is believed to allow only the session `default` (confirm on your version).
On Core, also set `ZENITH_WAHA_CORE_ORG=<the one organizationPartyId>`: that business uses `default` and
every other business sees "not available on this server". With WAHA Plus leave it unset — each business
gets its own session `zenith-<organizationPartyId>`.
