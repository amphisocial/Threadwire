# Installing Threadwire in your own AWS account

Threadwire runs as one container in your AWS account, with its data in a
PostgreSQL database you own. Your documents and records never leave your
account. Threadwire Docs is turned on by your license key; Delivery
Intelligence and Workforce Management are included in the same install and
turn on when your license includes them.

You need, from Threadwire:

- the image address and read access to it (Threadwire adds your AWS account ID)
- a license key (it starts with `TWL1.`)

## 1. What to set up in AWS

| Piece | Suggested | Notes |
| --- | --- | --- |
| Server | EC2, Amazon Linux 2023, t3.large (2 vCPU, 8 GB) | Docker and the Compose plugin installed |
| Database | RDS for PostgreSQL 15 or 16, db.t3.medium, 50 GB, encrypted | Private subnet, reachable from the server only |
| Web address | e.g. `docs.yourcompany.com` | DNS record pointing at the load balancer |
| HTTPS | Application Load Balancer with an ACM certificate | Forwards to the server's port 8080 |
| Backups | RDS automated backups, and an EBS snapshot schedule for the server | See section 6 |

Security groups: the load balancer accepts 443 from your users; the server
accepts 8080 from the load balancer only; the database accepts 5432 from the
server only. The server needs outbound HTTPS to pull updates from the image
registry, and to your mail server if Threadwire sends email.

Database: create an empty database (e.g. `threadwire`). Threadwire needs the
`pgcrypto` extension, which RDS has. The simplest is to let the installer use
the RDS master user the first time; it then creates every table itself. If
your policy needs a separate user, create it, make it the owner of the
database, and run `CREATE EXTENSION pgcrypto;` in that database once as the
master user.

Load balancer: use `/healthz` as the health check path. Send the
`X-Forwarded-Proto` and `X-Forwarded-Host` headers (the ALB does by default).

## 2. Start the container

On the server:

```bash
# Sign in to Threadwire's image registry (the account and region are in your welcome note)
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <registry address>

mkdir -p /opt/threadwire && cd /opt/threadwire
# Copy docker-compose.yml from Threadwire into this folder, then:
echo "THREADWIRE_IMAGE=<registry address>/threadwire/private-install:<version>" > .env
docker compose up -d
docker compose logs threadwire | grep "Setup code"
```

The last line prints a setup code like `K7QM-2XRD-9FHP`. Only someone with
access to the server can read it, which is what stops anyone else from
setting up your install first.

The server's EC2 role needs `ecr:GetAuthorizationToken`, and
`ecr:BatchGetImage` and `ecr:GetDownloadUrlForLayer` on Threadwire's
repository. Threadwire's side already allows your account.

## 3. Run the setup page

Open `https://docs.yourcompany.com/install/` and follow the steps:

1. **Setup code**: paste the code from the log.
2. **License**: paste your license key. The page shows who it's for, which
   products it turns on and when it ends.
3. **Site address**: the address people will use, e.g.
   `https://docs.yourcompany.com`. Invite and password emails link here.
4. **Database**: the RDS endpoint, port 5432, database name, user and
   password. Keep SSL on "Verify" for RDS. **Test connection** shows what's
   in the database before anything changes.
5. **Email**: your SMTP server (Amazon SES works). You can skip this and add
   it later; invites then show a link to send yourself.
6. **Install**, then create the first admin account with two-step sign-in.

The installer creates every table Threadwire needs. If the database already
has Threadwire tables, it adds only what's missing.

Prefer not to use the page? Set `TW_LICENSE_KEY`, `TW_SITE_URL`,
`DATABASE_URL`, `TW_DB_SSL` and `TW_SECRET_KEY` on the container (see the
commented lines in `docker-compose.yml`, or use AWS Secrets Manager), and the
install starts on its own. You still create the first admin at `/install/`.

### Optional: the AI assistant

Docs' assistant ("Ask your documents") and the AI features in the other
products call an AI model provider with your own account. Set
`ANTHROPIC_API_KEY` on the container, in the `environment:` section of
`docker-compose.yml`, and run `docker compose up -d`. Without a key the
assistant can't answer, and everything else works as usual.

## 4. Invite your people

In Docs, open **Settings ▸ People and groups ▸ Invite your staff**. Each
person gets an email to set a password and two-step sign-in. Your license
sets how many staff accounts you can have; people from your customers in the
customer portal don't count toward it.

## 5. Install settings

Admins can open `https://docs.yourcompany.com/install/` at any time to:

- see the license, the days left and the version running
- enter a renewed license key, or one that adds a product
- change the database or email server
- restart Threadwire

Thirty days before the license ends, admins see a reminder in Docs. A
license works through the end of its last day (UTC); within the hour after
that, Threadwire stops serving the apps until a renewed key is entered. Nothing is deleted: your data stays in your database, and it all
comes back as soon as the new key is in.

### Adding Delivery Intelligence or Workforce Management

They're already installed. In Docs, people see them in the sidebar with a
lock until your license includes them. To turn one on:

1. Get a license key from Threadwire that includes it, and enter it in
   Docs (click the product in the sidebar) or in Install settings.
2. Point DNS for `delivery.yourcompany.com` and/or
   `workforce.yourcompany.com` at the same load balancer, and add those names
   to its certificate. They use the same container and the same sign-in.

## 6. Backups

- **Database**: RDS automated backups (7 to 35 days) and, if you like,
  snapshots before each update. Everything people file is in the database.
- **Install settings**: the `threadwire-data` Docker volume holds
  `config.json` (license, database and email settings, and the key that
  protects stored secrets like two-step sign-in) and uploaded files. Keep it
  with an EBS snapshot schedule, or copy it somewhere safe:
  `docker run --rm -v threadwire_threadwire-data:/d -v $PWD:/b alpine tar czf /b/threadwire-data.tgz -C /d .`
  Without `config.json`'s secret key, people have to set up two-step sign-in
  again.

## 7. Updates

Threadwire tells you when a new version is out. To update:

```bash
cd /opt/threadwire
# optional: take an RDS snapshot first
docker compose pull
docker compose up -d
```

The new container applies any database changes by itself as it starts (the
log lists each step), then serves the new version. Expect a minute or two
where the site says "Threadwire is starting".

To pin a version, put it in `.env` (`THREADWIRE_IMAGE=...:2027.02.1`).
To go back within the same release (2027.02.1 to 2027.02.0), set the older
version in `.env` and run `docker compose up -d`. To go back further, restore
the RDS snapshot you took before the update along with the older version,
since the older version may not know the newer tables.

## 8. If something goes wrong

- `docker compose logs -f threadwire` shows the setup code, each database
  step, license checks and errors.
- `https://docs.yourcompany.com/healthz` answers `{"phase":"running"}` when
  all is well.
- "The server's clock is behind": fix the server time (it should use Amazon
  Time Sync) and restart.
- Send Threadwire the version number and the last 100 log lines
  (`docker compose logs --tail 100 threadwire`), after checking them for
  anything you'd rather not share.
