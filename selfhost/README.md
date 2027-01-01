# Private installs (internal)

How Threadwire runs in a customer's own cloud, and how we license, ship and
update it. The customer-facing guide is [INSTALL.md](INSTALL.md).

## How it fits together

One container (`selfhost/Dockerfile`) holds everything. Its only process at
the top is the **gateway** (`selfhost/gateway/`), which listens on 8080 and:

- runs first-run setup at `/install/` (setup code from the log, license key,
  site address, Postgres, SMTP, first admin)
- applies `db/schema.sql` and every file in `db/migrations/` on each start,
  recording each in `tw_schema_migrations` with its checksum, under an advisory
  lock; only new or changed files run
- starts the Threadwire API (uvicorn, 127.0.0.1:8000) and the Docs API (Node,
  127.0.0.1:8004) and restarts them if they stop
- checks the license at start and every hour, using the latest of the
  server's clock, the database's clock and the latest time the install has
  seen (`tw_install.last_seen`), so winding back a clock doesn't help
- serves Docs on the site's host name, and Delivery Intelligence and Workforce
  Management on `delivery.` and `workforce.` host names only when licensed
- gates the API by product: Docs paths, sign-in and people go through; the
  rest of `/api` belongs to Delivery Intelligence, `/api/workforce` to
  Workforce Management; `/api/platform`, `/api/billing`, `/api/contact` and
  case studies are never served
- once the license ends, answers 402 for everything except sign-in and
  `/install/`, so an admin can still enter a renewed key

The API runs with `TW_SELF_HOSTED=1`: products and seat limits come from the
license, the plan shows as "Private install", and sign-up is closed (the
first admin comes through the setup page; everyone else by invite).

## License keys

`TWL1.<payload>.<signature>`: base64url JSON (customer, products, issue and
end dates, optional staff limit, optional site host name) signed with
Ed25519. The image carries only the public key, baked into the bundled
gateway at build time, so an install can check a key but can't make one, and
an environment variable can't swap the key.

**Make the key pair once**, on a trusted computer:

```bash
node selfhost/tools/license.cjs keygen --out threadwire-license-private.key
```

- The **public** key goes in the repo variable `TW_LICENSE_PUBLIC_KEY`.
- The **private** key goes in a password manager, and in
  `TW_LICENSE_PRIVATE_KEY` in the Threadwire server's `backend/.env` so the
  platform admin page can issue keys. Never in the repo, an image or a
  ticket. Changing it means every customer needs a new image and a new key.

**Issue a key**: on threadwire.ai, platform admins open **Admin ▸ Private
installs**, fill in the customer, the products, the end date and optionally
a staff limit and the site host name. Each key is recorded in
`licenses_issued`. Or from the command line:

```bash
node selfhost/tools/license.cjs issue --private-key threadwire-license-private.key \
  --customer "Example Co" --products doc --expires 2027-12-31 --users 50 --site docs.example.com
node selfhost/tools/license.cjs show TWL1.…
```

Binding a key to the site's host name (`--site`) stops one key being reused
on a second install. A renewal is simply a new key with a later end date. To
add a product, issue a key that includes it; the customer enters it in Docs
or at `/install/` and the gateway restarts the services with it.

## Releasing an image

1. Merge the changes to main as usual.
2. Actions ▸ **Private install image** ▸ Run workflow, with a version like
   `2027.01.0`. It runs the gateway tests against Postgres, builds the image,
   checks that no `.py`, `.jsx`, `.map` or `.md` files are inside, starts it
   once, and pushes `2027.01.0`, `2027.01` and `latest` to ECR.
3. Tell the customer the version; they run `docker compose pull && docker
   compose up -d`.

Fixes for one customer: release a patch version (`2027.01.1`). Database
changes go in a new `db/migrations/NNN_*.sql` file and must be idempotent
(`IF NOT EXISTS`), and additive where possible, because they run by
themselves on the customer's database at start.

### AWS setup (once)

- An ECR repository, e.g. `threadwire/private-install`, with scan on push.
  Leave tag immutability off, because `latest` and `2027.01` move with each
  release; customers pin an exact version in their `.env`.
- An IAM role for GitHub's OIDC provider, trusted for this repository only,
  allowed `ecr:GetAuthorizationToken` and push actions on that repository.
  Its ARN goes in the repo variable `AWS_ROLE_ARN`; set `AWS_REGION` and
  `ECR_REPOSITORY` too.
- For each customer, add their AWS account ID to the repository policy:

```json
{
  "Sid": "CustomerPull-ExampleCo",
  "Effect": "Allow",
  "Principal": { "AWS": "arn:aws:iam::123456789012:root" },
  "Action": ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"]
}
```

For a customer without internet access to ECR: `docker save
<image> | gzip > threadwire-<version>.tar.gz`, hand it over, and they run
`docker load < threadwire-<version>.tar.gz`.

## What this protects, honestly

- **Source code**: the image has no Python source (compiled `.pyc` only), and
  the Node and browser code is bundled and minified without source maps. That
  stops casual reading and copying. It doesn't stop a determined engineer:
  `.pyc` files can be decompiled, minified JavaScript can be read, and the
  front-end code is sent to every browser anyway, as with any web app.
- **The license**: a key can't be forged or edited without our private key,
  and the clock check makes rolling back time useless. But the container runs
  on the customer's machine, so someone with root could in principle patch
  the check out of the bundled gateway. The contract is the real protection;
  the license makes staying within it the easy path and going around it a
  deliberate act.
- **Stronger options if a customer needs more**: compile the Python API with
  Cython or Nuitka into native modules, or keep the most valuable parts (for
  example the AI and forecasting logic) as a service we run, which the
  private install calls.

## Tests

```bash
TW_TEST_PG=postgres://user:pass@127.0.0.1:5432/postgres node --test selfhost/test/*.test.cjs
```

The gateway test makes and drops its own database, starts the gateway with
stand-ins for the two services, and walks through setup, the first admin,
product locks, a license that adds a product, a restart, an ended license
and a wound-back clock.
