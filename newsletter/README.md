# All About Netherlands newsletters

The static website sends signups to its own `/api/newsletter/signup` endpoint. Nginx
proxies only the newsletter routes to a separate private Compose worker. The worker
stores requests in SQLite and reads the published `/newsletter/feed.json` over the
internal Docker network. It has no GitHub credentials or access to other apps' data.
The website's normal releases refresh content without replacing the worker.

## Enable the sender

1. In [Resend Domains](https://resend.com/domains), verify the sending domain
   `runeward.io`. Use exactly the DKIM and sending records Resend provides. Keep
   inbound mail on Zoho. Leave receiving and tracking off in Resend.
2. In [Webhooks](https://resend.com/webhooks), add
   `https://allaboutnetherlands.nl/api/newsletter/events` for `email.bounced`,
   `email.complained` and `email.suppressed`. Keep the signing secret private.
3. Create a [Sending access key](https://resend.com/api-keys) restricted to
   `runeward.io`. On the staging server run
   `sudo python3 /srv/sites/aan-newsletter/activate.py`. Enter both secrets at
   the hidden prompts. The installer checks the sender using Resend's simulated
   recipient `delivered@resend.dev` before writing the file. The worker picks up
   the file in seconds. Use this same command to rotate credentials. Never commit
   the credentials or provide them to the static build.
4. Sign up with an inbox you control, confirm and check the welcome message. Verify
   the webhook with a dashboard test. Use the unsubscribe link when finished.

Without the key, readers see a pending message and a manual email option.
Unconfirmed requests expire after 14 days. The worker sends no digest until
the recipient explicitly selects at least one newsletter and confirms. Re-entering
an active address requests the management link. Repeated requests are limited
to one every six hours per address. Link GETs never change subscription state.

## Schedule and operations

Monday 09:00 and the first of each month 10:00 use Europe/Amsterdam time.
Each issue goes only to readers already confirmed at its cutoff. The weekly
edition includes the previous calendar week's official stories, upcoming
deadlines and one rotating practical guide. Stale news (over seven days old)
and incomplete monthly editions are held. Scheduling retries every five minutes
for three days (weekly) or five days (monthly). Provider retries reuse a stable
payload and idempotency key and stop after 23 hours. Monitor Resend quotas
and worker logs. A provider acceptance receipt does not prove inbox delivery.

Run these in a private admin session on staging. Only the list command prints
addresses. Never put its output in logs or source control.

```sh
sudo docker exec aan-newsletter-aan-newsletter-1 node worker.mjs status
sudo docker exec aan-newsletter-aan-newsletter-1 node worker.mjs list
# Type the requested address on stdin and end with Ctrl-D
sudo docker exec -i aan-newsletter-aan-newsletter-1 node worker.mjs remove
```

Unsubscribing removes the address, private links and queued deliveries.
The worker also removes matching subscribers on signed complaints, suppressions
and permanent bounces. Failed jobs and accepted message receipts are visible
in the worker status. Check failures before rotating keys. Keep the SQLite
database and any WAL files private and outside the public site.

## Deploying worker code

Welcome, weekly and monthly emails share the layout in `postcard.mjs`. Copy
`newsletter/art/` alongside the modules as `app/art/` for each release. Node
reads the PNGs at startup and Resend embeds them by content ID. No public image
host or build step is needed. The worker keeps plain text, preference links
and one-click unsubscribe headers. Confirmation and management links are
sent separately without artwork.

Run `node --test newsletter/newsletter.test.mjs` with Node 24. Tests use an
in-memory database, local HTTP and a fake sender. The Docker site build also
runs the tests. Local Astro dev signups are previews only.

The worker is separately maintained in `/srv/sites/aan-newsletter` on staging.
The directory contains `compose.yaml` and `activate.py`, a read-only `app/`
with the worker modules, a read-only `config/` (root and group 10001) and
`data/` owned by uid 10001 with mode 0700. Update only reviewed code and
recreate only this worker with `docker compose up -d --force-recreate --wait aan-newsletter`
from that directory. Keep one replica. Stop this service to pause processing.
Never remove its persistent data directory. No public ports are required.
