import asyncio
import hashlib
import json
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from typing import List, Optional
from pydantic import BaseModel, EmailStr, Field

from . import agent, agents, billing, case_studies, connectors_rest, db, emailer, importer, mfa, storage, workforce
from . import license as license_keys
from .ai import ai_complete
from .config import settings
from .crypto import decrypt_bytes, encrypt_str
from .security import hash_password, verify_password

COOKIE = "tw_session"
CONNECTOR_TYPES = {"jama", "jira", "doors", "jamf", "intune"}
WORKFORCE_ROLES = {
    "viewer",
    "discipline_manager",
    "engineering_project_lead",
    "program_manager",
}
WORKFORCE_DISCIPLINES = {"SW", "FW", "EE", "ME", "SE", "TE", "CM", "PM"}

# Starter list of US-registered companies for signup autocomplete.
try:
    COMPANIES = json.loads((Path(__file__).parent / "companies.json").read_text())
except Exception:
    COMPANIES = []


@asynccontextmanager
async def lifespan(_: FastAPI):
    await db.init_pool()
    yield
    await db.close_pool()


app = FastAPI(title="ThreadWire API", lifespan=lifespan)


# Field names people see, for the messages below.
_FIELD_NAMES = {
    "email": "email address", "password": "password", "company_legal_name": "company name",
    "full_name": "name", "state_of_incorporation": "state", "code": "code", "token": "link",
}


def _plain_validation_message(errors) -> str:
    """Turn FastAPI's list of input errors into one sentence a person can act on."""
    for e in errors or []:
        loc = [x for x in (e.get("loc") or []) if x not in ("body", "query", "path")]
        field = str(loc[-1]) if loc else ""
        kind = str(e.get("type") or "")
        ctx = e.get("ctx") or {}
        name = _FIELD_NAMES.get(field, field.replace("_", " ") or "details")
        if field == "password" and "too_short" in kind:
            return f"Use a password of at least {ctx.get('min_length', 10)} characters."
        if field == "email" or "email" in kind:
            return "Enter a valid email address."
        if "missing" in kind:
            return f"Fill in the {name}."
        if "too_short" in kind:
            return f"The {name} is too short."
        if "too_long" in kind:
            return f"The {name} is too long."
        return f"Check the {name}."
    return "Check the details and try again."


@app.exception_handler(RequestValidationError)
async def _validation_error(request: Request, exc: RequestValidationError):
    # Keep the field list for API callers, but make "detail" a sentence so
    # the apps can show it as it is.
    return JSONResponse(status_code=422, content={"detail": _plain_validation_message(exc.errors()), "errors": jsonable_errors(exc.errors())})


def jsonable_errors(errors):
    out = []
    for e in errors or []:
        out.append({"loc": [str(x) for x in (e.get("loc") or [])], "msg": str(e.get("msg") or ""), "type": str(e.get("type") or "")})
    return out
app.include_router(case_studies.router)  # /api/case-studies (public read, site-admin write)
app.include_router(workforce.router)     # /api/workforce (member read, org-admin write)
app.include_router(agents.router)        # /api/agents (AI Studio agent builder + runs + inbox)


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #
def normalize_name(name: str) -> str:
    return " ".join(name.lower().split())


def set_session_cookie(resp: Response, sid: str) -> None:
    kwargs = dict(max_age=settings.session_days * 86400, httponly=True,
                  secure=settings.cookie_secure, samesite="lax", path="/")
    if settings.cookie_domain:
        kwargs["domain"] = settings.cookie_domain  # share across *.threadwire.ai
    resp.set_cookie(COOKIE, sid, **kwargs)


async def create_session(con, user_id: uuid.UUID, mfa_passed: bool = True) -> str:
    expires = datetime.now(timezone.utc) + timedelta(days=settings.session_days)
    sid = await con.fetchval(
        "INSERT INTO sessions (user_id, expires_at, mfa_passed) VALUES ($1, $2, $3) RETURNING id",
        user_id, expires, mfa_passed)
    return str(sid)


async def load_session(request: Request):
    """Return the session+user row (including mfa fields) or None. Does NOT
    enforce the MFA gate — used by the verify endpoint and current_user."""
    raw = request.cookies.get(COOKIE)
    if not raw:
        return None
    try:
        sid = uuid.UUID(raw)
    except ValueError:
        return None
    async with db.pool().acquire() as con:
        return await con.fetchrow(
            """
            SELECT s.id AS session_id, s.mfa_passed,
                   u.id AS user_id, u.email, u.full_name, u.role, u.mfa_enabled, u.mfa_secret,
                   u.plan, u.stripe_customer_id,
                   u.is_active, u.license_assigned, u.approval_status,
                   u.workforce_role, u.workforce_discipline,
                   o.id AS org_id, o.legal_name, o.plan AS org_plan,
                   o.enterprise, o.stripe_customer_id AS org_stripe_customer_id,
                   o.quote_to_order, o.compliance_enabled,
                   o.products AS org_products,
                   u.product_grants, u.product_restrictions,
                   u.portal_customer, u.portal_customer_name
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            JOIN organizations o ON o.id = u.org_id
            WHERE s.id = $1 AND s.expires_at > now()
            """, sid)


async def current_user(request: Request) -> dict:
    """A signed-in member of the company. Customer portal accounts are turned
    away here, so they reach nothing but Threadwire Docs."""
    user = await current_user_or_portal(request)
    if user.get("portal_customer"):
        raise HTTPException(403, PORTAL_DETAIL)
    return user


PORTAL_DETAIL = "This account is for the customer portal in Threadwire Docs only."


async def current_user_or_portal(request: Request) -> dict:
    row = await load_session(request)
    if not row:
        raise HTTPException(401, "Not authenticated")
    if not row["is_active"]:
        raise HTTPException(403, "This Threadwire account is disabled")
    if not row["license_assigned"]:
        raise HTTPException(403, "No Threadwire license seat is assigned")
    if row["approval_status"] == "pending":
        raise HTTPException(403, PENDING_DETAIL)
    # Two-step sign-in is required for everyone, staff and customer portal
    # alike. A session only counts once its code was checked.
    if not row["mfa_enabled"] or not row["mfa_passed"]:
        raise HTTPException(401, "MFA required")
    return dict(row)


PENDING_DETAIL = "Your company's Threadwire admin hasn't approved your account yet. You can sign in once they do."


# --------------------------------------------------------------------------- #
# company plans: one plan per company by number of users, with storage
# --------------------------------------------------------------------------- #
def plan_info(plan_key, storage_limit_gb=None) -> dict:
    if settings.self_hosted:
        # A private install's limits come from its license, and its files sit on
        # the customer's own storage, so only the license's user count applies.
        return {"key": "private", "label": "Private install", "min_users": 1,
                "users": settings.license_max_users, "storage_gb": int(storage_limit_gb or 1048576),
                "plans": []}
    key = plan_key if plan_key in settings.PLANS else "team"
    p = settings.PLANS[key]
    return {"key": key, "label": p["label"], "min_users": p["min_users"], "users": p["users"],
            "storage_gb": int(storage_limit_gb or p["storage_gb"]),
            "plans": [{"key": k, "label": v["label"], "min_users": v["min_users"], "users": v["users"],
                       "storage_gb": v["storage_gb"]} for k, v in settings.PLANS.items()]}


async def seats_used(con, org_id, exclude_user=None) -> int:
    """Users that count toward the plan: active, licensed and approved."""
    return int(await con.fetchval(
        "SELECT count(*) FROM users WHERE org_id=$1 AND is_active AND license_assigned "
        "AND approval_status='approved' AND portal_customer IS NULL AND ($2::uuid IS NULL OR id <> $2)",
        org_id, exclude_user) or 0)


async def storage_used_bytes(con, org_id) -> int:
    """Files the company keeps: Threadwire Docs files plus compliance documents."""
    return int(await con.fetchval(
        "SELECT COALESCE((SELECT sum(size_bytes) FROM doc_files WHERE org_id=$1), 0) "
        "     + COALESCE((SELECT sum(size_bytes) FROM documents WHERE org_id=$1), 0)", org_id) or 0)


async def ensure_seat(con, org_id, exclude_user=None):
    """Raise 409 when one more user would go past the company's plan. Locks the
    company row so two admins can't both take the last seat."""
    org = await con.fetchrow("SELECT plan, storage_limit_gb FROM organizations WHERE id=$1 FOR UPDATE", org_id)
    info = plan_info(org and org["plan"], org and org["storage_limit_gb"])
    if info["users"] is None:
        return
    used = await seats_used(con, org_id, exclude_user)
    if used + 1 > info["users"]:
        raise HTTPException(409, "Your company's %s plan allows up to %d users, and all of them are in use. "
                                 "Ask Threadwire to move you to a bigger plan, or turn off someone who no longer needs access."
                            % (info["label"], info["users"]))


workforce.wire_auth(current_user)  # give the workforce router the auth dependency
agents.wire_auth(current_user)     # give the AI Studio agent router the auth dependency


def user_public(row) -> dict:
    return {
        "email": row["email"],
        "full_name": row["full_name"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
        "license_assigned": bool(row["license_assigned"]),
        "workforce_role": row["workforce_role"] or "viewer",
        "workforce_discipline": row["workforce_discipline"],
        "org": {"legal_name": row["legal_name"]},
    }


PRODUCT_KEYS = ("delivery", "workforce", "requirements")


def effective_products(row) -> list:
    """(company baseline ∪ per-user grants) − per-user restrictions, ordered.
    In a private install, only the products its license turns on count."""
    base = set(row.get("org_products") or [])
    grants = set(row.get("product_grants") or [])
    restrict = set(row.get("product_restrictions") or [])
    eff = (base | grants) - restrict
    if settings.self_hosted:
        eff &= set(settings.licensed_products)
    return [p for p in PRODUCT_KEYS if p in eff]


def is_unlimited(user) -> bool:
    # A private install is paid for by its license, so no per-user caps apply.
    return settings.self_hosted or bool(user.get("enterprise")) or (user.get("plan") == "pro")


def plan_label(user) -> str:
    if settings.self_hosted or user.get("enterprise"):
        return "enterprise"
    return user.get("plan") or "free"


async def usage_today(con, user_id) -> int:
    row = await con.fetchrow(
        "SELECT tokens FROM usage_daily WHERE user_id = $1 AND usage_date = CURRENT_DATE", user_id)
    return row["tokens"] if row else 0


async def bump_usage(con, user_id, org_id) -> None:
    await con.execute(
        "INSERT INTO usage_daily (user_id, org_id, usage_date, tokens) VALUES ($1,$2,CURRENT_DATE,1) "
        "ON CONFLICT (user_id, usage_date) DO UPDATE SET tokens = usage_daily.tokens + 1",
        user_id, org_id)


# --------------------------------------------------------------------------- #
# schemas
# --------------------------------------------------------------------------- #
class RegisterIn(BaseModel):
    company_legal_name: str = Field(min_length=2, max_length=200)
    state_of_incorporation: Optional[str] = Field(default=None, max_length=60)
    full_name: Optional[str] = Field(default=None, max_length=120)
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)
    accept_terms: bool = False


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class ConnectorIn(BaseModel):
    auth_method: str = Field(default="api_token")
    config: dict = Field(default_factory=dict)
    secret: Optional[str] = None


class ChatMessage(BaseModel):
    role: str
    content: str = Field(max_length=8000)


class ChatIn(BaseModel):
    system: Optional[str] = Field(default=None, max_length=120000)
    messages: list[ChatMessage] = Field(min_length=1, max_length=16)
    page: Optional[str] = Field(default=None, max_length=40)


# --------------------------------------------------------------------------- #
# health + company lookup
# --------------------------------------------------------------------------- #
@app.get("/api/health")
async def health():
    return {"ok": True}


class ContactIn(BaseModel):
    company: str = Field(..., min_length=1, max_length=200)
    name: str = Field(..., min_length=1, max_length=200)
    email: EmailStr
    phone: str = Field("", max_length=50)
    preferred_contact: str = Field("Email", max_length=50)
    website: str = Field("", max_length=300)
    captcha_token: str = Field(..., min_length=1)  # client-side honeypot value; "ok" means passed


@app.post("/api/contact")
async def contact(body: ContactIn):
    # Simple honeypot check — real bots fill hidden fields; JS sets this to "ok"
    if body.captcha_token != "ok":
        raise HTTPException(status_code=400, detail="Captcha check failed")
    sent = emailer.send_contact_email(
        company=body.company,
        name=body.name,
        email=body.email,
        phone=body.phone,
        preferred_contact=body.preferred_contact,
        website=body.website,
    )
    # Always return success to the user — if SMTP isn't configured the submission is lost
    # gracefully rather than showing an error (add logging here if needed).
    return {"ok": True, "delivered": sent}


async def companies_search(q: str = ""):
    ql = q.strip().lower()
    if len(ql) < 2:
        return []
    out, seen = [], set()
    # Companies already registered on ThreadWire come first (so teammates pick them).
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT legal_name, state_of_incorporation FROM organizations "
            "WHERE normalized_name LIKE '%' || $1 || '%' ORDER BY legal_name LIMIT 10", ql)
    for r in rows:
        norm = " ".join(r["legal_name"].lower().split())
        if norm in seen:
            continue
        seen.add(norm)
        out.append({"name": r["legal_name"], "state": r["state_of_incorporation"] or "", "registered": True})
    # Then the well-known seed list.
    for c in COMPANIES:
        norm = " ".join(c["name"].lower().split())
        if ql in c["name"].lower() and norm not in seen:
            seen.add(norm)
            out.append({"name": c["name"], "state": c.get("state", ""), "registered": False})
    return out[:10]


# --------------------------------------------------------------------------- #
# auth + MFA
# --------------------------------------------------------------------------- #
@app.post("/api/auth/register")
async def register(body: RegisterIn, resp: Response, background: BackgroundTasks):
    if not body.accept_terms:
        raise HTTPException(400, "Please accept the Terms of Service to continue.")
    norm = normalize_name(body.company_legal_name)
    secret = mfa.new_secret()
    async with db.pool().acquire() as con:
        async with con.transaction():
            # A private install has one company. Its first admin signs up from
            # the setup page; everyone after that joins by invite.
            if settings.self_hosted and await con.fetchval("SELECT 1 FROM users LIMIT 1"):
                raise HTTPException(403, "New accounts join by invite from your Threadwire admin.")
            if await con.fetchval("SELECT 1 FROM users WHERE lower(email) = lower($1)", body.email):
                raise HTTPException(409, "That email is already in use")

            org = await con.fetchrow(
                "SELECT id, legal_name FROM organizations WHERE normalized_name = $1", norm)
            if org:
                # Company already exists: this person asks to join as a member and
                # waits until that company's admin approves them. A company name
                # alone is not proof that someone works there.
                org_id, org_name, role, joined = org["id"], org["legal_name"], "member", True
            else:
                # New company: this person creates it and becomes its admin.
                org_id = await con.fetchval(
                    "INSERT INTO organizations (legal_name, normalized_name, state_of_incorporation) "
                    "VALUES ($1, $2, $3) RETURNING id",
                    body.company_legal_name.strip(), norm, body.state_of_incorporation)
                org_name, role, joined = body.company_legal_name.strip(), "org_admin", False

            user_id = await con.fetchval(
                "INSERT INTO users (org_id, email, full_name, password_hash, role, mfa_secret, mfa_enabled, approval_status, "
                "terms_accepted_at, terms_version) "
                "VALUES ($1, $2, $3, $4, $5, $6, false, $7, now(), $8) RETURNING id",
                org_id, body.email, body.full_name, hash_password(body.password), role, encrypt_str(secret),
                "pending" if joined else "approved", settings.terms_version)
            sid = await create_session(con, user_id, mfa_passed=False)
            admins = await con.fetch(
                "SELECT email FROM users WHERE org_id=$1 AND role='org_admin' AND is_active "
                "AND approval_status='approved'", org_id) if joined else []

    for a in admins:
        background.add_task(emailer.send_join_request_email, a["email"], org_name, body.full_name or "",
                            body.email, settings.app_base_url.rstrip("/") + "/?login=1")
    set_session_cookie(resp, sid)
    uri = mfa.provisioning_uri(secret, body.email)
    return {
        "mfa_setup": {"otpauth_uri": uri, "qr_svg": mfa.qr_svg(uri), "secret": secret},
        "email": body.email, "role": role, "joined": joined, "pending": joined, "org": {"legal_name": org_name},
    }


@app.post("/api/auth/mfa/verify")
async def mfa_verify(body: CodeIn, request: Request):
    row = await load_session(request)
    if not row:
        raise HTTPException(401, "Not authenticated")
    secret = decrypt_bytes(row["mfa_secret"]) if row["mfa_secret"] else None
    if not secret or not mfa.verify(secret, body.code):
        raise HTTPException(401, "Invalid authentication code")
    async with db.pool().acquire() as con:
        await con.execute("UPDATE users SET mfa_enabled = true WHERE id = $1", row["user_id"])
        await con.execute("UPDATE sessions SET mfa_passed = true WHERE id = $1", row["session_id"])
    return user_public(row)


@app.post("/api/auth/login")
async def login(body: LoginIn, resp: Response):
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "SELECT u.id, u.email, u.full_name, u.role, u.password_hash, u.mfa_enabled, u.mfa_secret, "
            "u.is_active, u.license_assigned, u.approval_status, u.workforce_role, u.workforce_discipline, "
            "o.legal_name "
            "FROM users u JOIN organizations o ON o.id = u.org_id "
            "WHERE lower(u.email) = lower($1)",
            body.email)
        if not row or not verify_password(row["password_hash"], body.password):
            raise HTTPException(401, "Invalid email or password")
        if not row["is_active"]:
            raise HTTPException(403, "This Threadwire account is disabled")
        if not row["license_assigned"]:
            raise HTTPException(403, "No Threadwire license seat is assigned")
        if row["approval_status"] == "pending":
            raise HTTPException(403, PENDING_DETAIL)
        # Two-step sign-in is required for everyone. Someone who never finished
        # setting it up is shown the setup again before they get in.
        setup = None
        if not row["mfa_enabled"]:
            secret = decrypt_bytes(row["mfa_secret"]) if row["mfa_secret"] else None
            if not secret:
                secret = mfa.new_secret()
                await con.execute("UPDATE users SET mfa_secret=$1 WHERE id=$2", encrypt_str(secret), row["id"])
            uri = mfa.provisioning_uri(secret, row["email"])
            setup = {"otpauth_uri": uri, "qr_svg": mfa.qr_svg(uri), "secret": secret}
        sid = await create_session(con, row["id"], mfa_passed=False)

    set_session_cookie(resp, sid)
    return {"mfa_required": True, "mfa_setup": setup} if setup else {"mfa_required": True}


@app.post("/api/auth/logout")
async def logout(request: Request, resp: Response):
    raw = request.cookies.get(COOKIE)
    if raw:
        try:
            sid = uuid.UUID(raw)
            async with db.pool().acquire() as con:
                await con.execute("DELETE FROM sessions WHERE id = $1", sid)
        except ValueError:
            pass
    if settings.cookie_domain:
        resp.delete_cookie(COOKIE, path="/", domain=settings.cookie_domain)
    else:
        resp.delete_cookie(COOKIE, path="/")
    return {"ok": True}


# --------------------------------------------------------------------------- #
# password reset ("Forgot password")
# --------------------------------------------------------------------------- #
# A reset link carries a random token. Only its SHA-256 hash is stored, it
# expires after RESET_MINUTES, works once, and using it signs the person out
# everywhere. The request endpoint always answers the same way, so it never
# shows whether an email has an account.
RESET_MINUTES = 30
RESET_PER_EMAIL_PER_HOUR = 3
RESET_PER_IP = (5, 15 * 60)          # requests, window in seconds
RESET_TRIES_PER_IP = (20, 15 * 60)   # set-password attempts, window in seconds
_reset_hits: dict = {}


def _client_ip(request: Request) -> str:
    # nginx sits in front on the same machine: trust what it adds, not what
    # the browser sends (the last X-Forwarded-For entry is nginx's own).
    real = request.headers.get("x-real-ip")
    if real:
        return real.strip()[:64]
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[-1].strip()[:64]
    return (request.client.host if request.client else "unknown")[:64]


def _rate_limited(kind: str, ip: str, limit: tuple) -> bool:
    count, window = limit
    now = time.monotonic()
    key = (kind, ip)
    hits = [t for t in _reset_hits.get(key, []) if now - t < window]
    if len(hits) >= count:
        _reset_hits[key] = hits
        return True
    hits.append(now)
    _reset_hits[key] = hits
    if len(_reset_hits) > 5000:  # keep memory bounded
        for k in list(_reset_hits)[:1000]:
            _reset_hits.pop(k, None)
    return False


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=10, max_length=200)


async def _send_reset_link(email: str, ip: str) -> None:
    try:
        async with db.pool().acquire() as con:
            user = await con.fetchrow(
                "SELECT id, email, full_name, is_active FROM users WHERE lower(email) = lower($1)", email)
            if not user or not user["is_active"]:
                return
            recent = await con.fetchval(
                "SELECT count(*) FROM password_resets WHERE user_id = $1 AND created_at > now() - interval '1 hour'",
                user["id"])
            if recent >= RESET_PER_EMAIL_PER_HOUR:
                return
            token = secrets.token_urlsafe(32)
            async with con.transaction():
                # Only the newest link works.
                await con.execute(
                    "UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", user["id"])
                await con.execute(
                    "INSERT INTO password_resets (user_id, token_hash, requested_ip, expires_at) "
                    "VALUES ($1, $2, $3, now() + make_interval(mins => $4))",
                    user["id"], _hash_token(token), ip, RESET_MINUTES)
        url = settings.app_base_url.rstrip("/") + "/reset-password?token=" + token
        sent = await asyncio.to_thread(
            emailer.send_password_reset_email, user["email"], user["full_name"] or "", url, RESET_MINUTES)
        if not sent:
            print("password reset: email not sent (check the SMTP settings)", flush=True)
    except Exception as e:  # never surface to the requester
        print(f"password reset error: {e}", flush=True)


@app.post("/api/auth/password/forgot")
async def forgot_password(body: ForgotIn, request: Request, background: BackgroundTasks):
    ip = _client_ip(request)
    if _rate_limited("forgot", ip, RESET_PER_IP):
        raise HTTPException(429, "Too many requests. Try again in a few minutes.")
    # The lookup and the email happen after the answer is sent, so the answer
    # and its timing are the same whether or not the email has an account.
    background.add_task(_send_reset_link, str(body.email), ip)
    return {"ok": True}


@app.post("/api/auth/password/reset")
async def reset_password(body: ResetIn, request: Request):
    if _rate_limited("reset", _client_ip(request), RESET_TRIES_PER_IP):
        raise HTTPException(429, "Too many tries. Try again in a few minutes.")
    async with db.pool().acquire() as con:
        async with con.transaction():
            row = await con.fetchrow(
                "SELECT r.id, r.user_id FROM password_resets r JOIN users u ON u.id = r.user_id "
                "WHERE r.token_hash = $1 AND r.used_at IS NULL AND r.expires_at > now() AND u.is_active "
                "FOR UPDATE OF r", _hash_token(body.token))
            if not row:
                raise HTTPException(400, "This reset link has expired or was already used. Ask for a new one.")
            await con.execute("UPDATE users SET password_hash = $2 WHERE id = $1",
                              row["user_id"], hash_password(body.password))
            await con.execute("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL",
                              row["user_id"])
            # Sign out everywhere, so an old session can't outlive the change.
            await con.execute("DELETE FROM sessions WHERE user_id = $1", row["user_id"])
    return {"ok": True}


@app.get("/api/me")
async def me(user: dict = Depends(current_user_or_portal)):
    if user.get("portal_customer"):
        # Customer portal: just enough for Threadwire Docs to know who this is.
        return {
            "email": user["email"], "full_name": user["full_name"], "role": "member",
            "is_active": True, "org": {"legal_name": user["legal_name"]},
            "org_id": str(user["org_id"]), "products": [], "company_products": [],
            "is_platform_admin": False,
            "portal": {"customer": user["portal_customer"], "customer_name": user["portal_customer_name"],
                       "url": settings.doc_base_url},
        }
    async with db.pool().acquire() as con:
        used = await usage_today(con, user["user_id"])
    pub = user_public(user)
    unlimited = is_unlimited(user)
    pub["plan"] = plan_label(user)
    pub["unlimited"] = unlimited
    pub["tokens_used_today"] = used
    pub["daily_limit"] = None if unlimited else settings.free_daily_tokens
    pub["billing_configured"] = bool(settings.stripe_secret_key)
    pub["billing_mode"] = "live" if settings._payment_live else "test"
    pub["quote_to_order"] = bool(user.get("quote_to_order"))
    pub["compliance_enabled"] = bool(user.get("compliance_enabled"))
    pub["products"] = effective_products(user)          # effective entitlements
    pub["company_products"] = [p for p in (user.get("org_products") or [])
                               if not settings.self_hosted or p in settings.licensed_products]
    pub["self_hosted"] = settings.self_hosted
    pub["product_grants"] = list(user.get("product_grants") or [])
    pub["product_restrictions"] = list(user.get("product_restrictions") or [])
    pub["is_platform_admin"] = user.get("role") == "superadmin"
    pub["org_id"] = str(user["org_id"]) if user.get("org_id") else None  # lets Threadwire Docs keep each company's vault apart
    pub["company_plan"] = user.get("org_plan") or "team"
    return pub


# --------------------------------------------------------------------------- #
# Platform admin (role = superadmin): product subscription management
# --------------------------------------------------------------------------- #
def require_platform_admin(user: dict):
    if user.get("role") != "superadmin":
        raise HTTPException(403, "Platform admins only")


def _clean_products(items) -> list:
    seen = [p for p in (items or []) if p in PRODUCT_KEYS]
    return [p for p in PRODUCT_KEYS if p in set(seen)]


@app.get("/api/platform/products")
async def platform_products(user: dict = Depends(current_user)):
    require_platform_admin(user)
    return {"products": list(PRODUCT_KEYS)}


@app.get("/api/platform/orgs")
async def platform_orgs(user: dict = Depends(current_user)):
    require_platform_admin(user)
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT o.id, o.legal_name, o.products, o.plan, o.storage_limit_gb, "
            "       (SELECT count(*) FROM users u WHERE u.org_id = o.id AND u.portal_customer IS NULL) AS member_count, "
            "       (SELECT count(*) FROM users u WHERE u.org_id = o.id AND u.is_active AND u.license_assigned "
            "          AND u.approval_status = 'approved' AND u.portal_customer IS NULL) AS users_used, "
            "       (SELECT count(*) FROM users u WHERE u.org_id = o.id AND u.portal_customer IS NOT NULL) AS portal_count "
            "FROM organizations o ORDER BY o.legal_name")
    out = []
    for r in rows:
        info = plan_info(r["plan"], r["storage_limit_gb"])
        out.append({"id": str(r["id"]), "legal_name": r["legal_name"],
                    "products": list(r["products"] or []), "member_count": r["member_count"],
                    "plan": info["key"], "plan_label": info["label"], "plan_users": info["users"],
                    "storage_gb": info["storage_gb"], "storage_limit_gb": r["storage_limit_gb"],
                    "users_used": r["users_used"], "portal_people": r["portal_count"]})
    return out


class CompanyProductsIn(BaseModel):
    products: List[str]


class CompanyPlanIn(BaseModel):
    plan: str
    storage_limit_gb: Optional[int] = Field(default=None, ge=1, le=1_000_000)


@app.put("/api/platform/orgs/{org_id}/plan")
async def set_company_plan(org_id: str, body: CompanyPlanIn, user: dict = Depends(current_user)):
    """Move a company to another plan. Plans aren't sold online yet, so only a
    Threadwire platform admin changes them. A plan smaller than the users the
    company already has is refused."""
    require_platform_admin(user)
    if body.plan not in settings.PLANS:
        raise HTTPException(400, "Unknown plan")
    try:
        oid = uuid.UUID(org_id)
    except ValueError:
        raise HTTPException(400, "Invalid company id")
    async with db.pool().acquire() as con:
        async with con.transaction():
            if not await con.fetchval("SELECT 1 FROM organizations WHERE id=$1 FOR UPDATE", oid):
                raise HTTPException(404, "Company not found")
            used = await seats_used(con, oid)
            cap = settings.PLANS[body.plan]["users"]
            if cap is not None and used > cap:
                raise HTTPException(409, "This company already has %d users, more than the %s plan allows (%d)."
                                    % (used, settings.PLANS[body.plan]["label"], cap))
            await con.execute("UPDATE organizations SET plan=$2, storage_limit_gb=$3 WHERE id=$1",
                              oid, body.plan, body.storage_limit_gb)
    return {"id": org_id, **plan_info(body.plan, body.storage_limit_gb), "users_used": used}


# --------------------------------------------------------------------------- #
# Platform admin: license keys for private installs (a customer running
# Threadwire in its own cloud). Signed here with TW_LICENSE_PRIVATE_KEY; the
# install checks them with the matching public key baked into its image.
# --------------------------------------------------------------------------- #
class LicenseIssueIn(BaseModel):
    customer: str = Field(min_length=1, max_length=200)
    products: List[str] = Field(min_length=1)
    expires: str = Field(min_length=10, max_length=10)
    users: Optional[int] = Field(default=None, ge=1, le=1_000_000)
    site: Optional[str] = Field(default=None, max_length=253)
    note: Optional[str] = Field(default=None, max_length=500)


def _license_row(r) -> dict:
    return {"license_id": r["license_id"], "customer": r["customer"], "products": list(r["products"] or []),
            "expires": r["expires_on"].isoformat(), "users": r["max_users"], "site": r["site"], "note": r["note"],
            "license_key": r["license_key"], "issued_at": r["issued_at"].isoformat(),
            "issued_by": r["issued_by_email"]}


@app.get("/api/platform/licenses")
async def platform_licenses(user: dict = Depends(current_user)):
    require_platform_admin(user)
    public_key = None
    if settings.license_private_key:
        try:
            public_key = license_keys.public_key_b64(settings.license_private_key)
        except ValueError:
            public_key = None
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT l.*, u.email AS issued_by_email FROM licenses_issued l "
            "LEFT JOIN users u ON u.id = l.issued_by ORDER BY l.issued_at DESC LIMIT 500")
    return {"configured": bool(public_key), "public_key": public_key,
            "products": list(license_keys.PRODUCTS), "licenses": [_license_row(r) for r in rows]}


@app.post("/api/platform/licenses")
async def issue_license(body: LicenseIssueIn, user: dict = Depends(current_user)):
    require_platform_admin(user)
    if settings.self_hosted:
        raise HTTPException(403, "License keys are issued by Threadwire, not from an install.")
    if not settings.license_private_key:
        raise HTTPException(409, "TW_LICENSE_PRIVATE_KEY isn't set on this server, so no key can be signed.")
    try:
        key, payload = license_keys.sign(body.model_dump(), settings.license_private_key)
    except ValueError as e:
        raise HTTPException(400, str(e))
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "INSERT INTO licenses_issued (license_id, customer, products, expires_on, max_users, site, note, license_key, issued_by) "
            "VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9) "
            "RETURNING *, (SELECT email FROM users WHERE id = $9) AS issued_by_email",
            payload["id"], payload["customer"], payload["products"], datetime.fromisoformat(payload["expires"]).date(),
            payload["users"], payload["site"], (body.note or "").strip() or None, key, user["user_id"])
    return _license_row(row)


@app.put("/api/platform/orgs/{org_id}/products")
async def set_company_products(org_id: str, body: CompanyProductsIn, user: dict = Depends(current_user)):
    require_platform_admin(user)
    products = _clean_products(body.products)
    async with db.pool().acquire() as con:
        updated = await con.fetchval(
            "UPDATE organizations SET products = $2 WHERE id = $1 RETURNING id", org_id, products)
    if not updated:
        raise HTTPException(404, "Company not found")
    return {"id": org_id, "products": products}


@app.get("/api/platform/orgs/{org_id}/users")
async def platform_org_users(org_id: str, user: dict = Depends(current_user)):
    require_platform_admin(user)
    async with db.pool().acquire() as con:
        org = await con.fetchrow("SELECT products FROM organizations WHERE id = $1", org_id)
        if not org:
            raise HTTPException(404, "Company not found")
        rows = await con.fetch(
            "SELECT id, email, full_name, role, is_active, "
            "       product_grants, product_restrictions "
            "FROM users WHERE org_id = $1 AND portal_customer IS NULL ORDER BY email", org_id)
    base = set(org["products"] or [])
    out = []
    for r in rows:
        grants = set(r["product_grants"] or [])
        restrict = set(r["product_restrictions"] or [])
        eff = [p for p in PRODUCT_KEYS if p in ((base | grants) - restrict)]
        out.append({"id": str(r["id"]), "email": r["email"], "full_name": r["full_name"],
                    "role": r["role"], "is_active": bool(r["is_active"]),
                    "grants": list(r["product_grants"] or []),
                    "restrictions": list(r["product_restrictions"] or []),
                    "effective": eff})
    return {"company_products": list(base), "users": out}


class UserProductsIn(BaseModel):
    grants: Optional[List[str]] = None
    restrictions: Optional[List[str]] = None


@app.put("/api/platform/users/{user_id}/products")
async def set_user_products(user_id: str, body: UserProductsIn, user: dict = Depends(current_user)):
    require_platform_admin(user)
    grants = _clean_products(body.grants) if body.grants is not None else None
    restrict = _clean_products(body.restrictions) if body.restrictions is not None else None
    sets, args = [], [user_id]
    if grants is not None:
        args.append(grants); sets.append(f"product_grants = ${len(args)}")
    if restrict is not None:
        args.append(restrict); sets.append(f"product_restrictions = ${len(args)}")
    if not sets:
        raise HTTPException(400, "Nothing to update")
    async with db.pool().acquire() as con:
        updated = await con.fetchval(
            f"UPDATE users SET {', '.join(sets)} WHERE id = $1 RETURNING id", *args)
    if not updated:
        raise HTTPException(404, "User not found")
    return {"id": user_id, "grants": grants, "restrictions": restrict}


class OrgSettingsIn(BaseModel):
    quote_to_order: Optional[bool] = None
    compliance_enabled: Optional[bool] = None


@app.patch("/api/admin/settings")
async def update_org_settings(body: OrgSettingsIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    fields = {k: v for k, v in body.dict(exclude_unset=True).items() if v is not None}
    if not fields:
        raise HTTPException(400, "Nothing to update")
    sets = ", ".join("%s=$%d" % (k, i + 2) for i, k in enumerate(fields))
    async with db.pool().acquire() as con:
        await con.execute("UPDATE organizations SET %s WHERE id=$1" % sets,
                          user["org_id"], *fields.values())
    return fields


# --------------------------------------------------------------------------- #
# connector credentials (org-scoped; secrets encrypted, never returned)
# --------------------------------------------------------------------------- #
@app.get("/api/connectors")
async def list_connectors(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT type, auth_method, config, secret_last4, updated_at, "
            "(secret_ciphertext IS NOT NULL) AS has_secret "
            "FROM connector_credentials WHERE org_id = $1 ORDER BY type", user["org_id"])
    return [{"type": r["type"], "auth_method": r["auth_method"], "config": r["config"],
             "has_secret": r["has_secret"], "secret_last4": r["secret_last4"],
             "updated_at": r["updated_at"].isoformat()} for r in rows]


@app.put("/api/connectors/{ctype}")
async def upsert_connector(ctype: str, body: ConnectorIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only an org admin can configure connectors")
    if ctype not in CONNECTOR_TYPES:
        raise HTTPException(400, "Unknown connector type")
    cipher = encrypt_str(body.secret) if body.secret else None
    last4 = body.secret[-4:] if body.secret else None
    async with db.pool().acquire() as con:
        await con.execute(
            """
            INSERT INTO connector_credentials
                (org_id, type, auth_method, config, secret_ciphertext, secret_last4, updated_by, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, now())
            ON CONFLICT (org_id, type) DO UPDATE SET
                auth_method = EXCLUDED.auth_method,
                config = EXCLUDED.config,
                secret_ciphertext = COALESCE(EXCLUDED.secret_ciphertext, connector_credentials.secret_ciphertext),
                secret_last4 = COALESCE(EXCLUDED.secret_last4, connector_credentials.secret_last4),
                updated_by = EXCLUDED.updated_by, updated_at = now()
            """,
            user["org_id"], ctype, body.auth_method, body.config, cipher, last4, user["user_id"])
    return {"ok": True, "type": ctype}


@app.delete("/api/connectors/{ctype}")
async def delete_connector(ctype: str, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only an org admin can remove connectors")
    async with db.pool().acquire() as con:
        await con.execute("DELETE FROM connector_credentials WHERE org_id = $1 AND type = $2",
                          user["org_id"], ctype)
    return {"ok": True}


# --------------------------------------------------------------------------- #
# AI proxy — requires a valid (MFA-passed) session
# --------------------------------------------------------------------------- #
async def _compliance_context(con, org_id, user_text: str) -> str:
    """Summary of compliance data for the assistant, plus the full trace of any lot
    the user mentions — so 'compile the trace map for lot X' works in chat."""
    lot_count = await con.fetchval("SELECT count(*) FROM lots WHERE org_id=$1", org_id)
    if not lot_count:
        return ""
    open_ncrs = await con.fetchval("SELECT count(*) FROM ncrs WHERE org_id=$1 AND status='open'", org_id)
    doc_count = await con.fetchval("SELECT count(*) FROM documents WHERE org_id=$1", org_id)
    parts = ["COMPLIANCE DATA: %d lots, %d open NCR/CAPA, %d documents on file. "
             "A Device History Record (DHR) trace map can be compiled per lot." % (lot_count, open_ncrs, doc_count)]
    rows = await con.fetch("SELECT lot_number FROM lots WHERE org_id=$1", org_id)
    text_up = (user_text or "").upper()
    matched = [r["lot_number"] for r in rows if r["lot_number"] and r["lot_number"].upper() in text_up][:2]
    if matched:
        parts.insert(0, "The user references specific lot(s). Compile a concise DHR trace summary; cite "
                        "documents by title in [brackets]; flag any open NCR/CAPA or hold as a compliance "
                        "risk; do not invent data beyond what is provided.")
    for lot in matched:
        lr = await con.fetchrow(
            "SELECT part_number, work_order, quantity, site, company_ref, mfg_date, status, disposition "
            "FROM lots WHERE org_id=$1 AND lot_number=$2", org_id, lot)
        insp = await con.fetch(
            "SELECT inspection_type, result, inspector, inspected_at, ncr_number, notes "
            "FROM inspections WHERE org_id=$1 AND lot_number=$2 ORDER BY inspected_at NULLS LAST", org_id, lot)
        ncrs = await con.fetch(
            "SELECT ncr_number, description, disposition, capa_number, status FROM ncrs "
            "WHERE org_id=$1 AND lot_number=$2", org_id, lot)
        docs = await con.fetch(
            "SELECT title, doc_type, left(content_text, 500) AS excerpt FROM documents "
            "WHERE org_id=$1 AND (lot_number=$2 OR (part_number<>'' AND part_number=$3)) LIMIT 6",
            org_id, lot, (lr["part_number"] if lr else ""))
        b = ["\nTRACE for lot %s:" % lot]
        if lr:
            b.append("  part=%s wo=%s qty=%s site=%s company=%s mfg=%s status=%s disposition=%s" % (
                lr["part_number"], lr["work_order"], lr["quantity"], lr["site"], lr["company_ref"],
                lr["mfg_date"], lr["status"], lr["disposition"]))
        for i in insp:
            b.append("  inspection %s %s result=%s by %s ncr=%s note=%s" % (
                i["inspected_at"], i["inspection_type"], i["result"], i["inspector"], i["ncr_number"], i["notes"]))
        for n in ncrs:
            b.append("  NCR %s [%s] %s disp=%s capa=%s" % (
                n["ncr_number"], n["status"], n["description"], n["disposition"], n["capa_number"]))
        for d in docs:
            b.append("  DOC [%s] %s :: %s" % (d["doc_type"], d["title"], (d["excerpt"] or "").replace("\n", " ")))
        parts.append("\n".join(b))
    return "\n".join(parts)


PAGE_CONTEXT_TABLES = {
    "visibility": ("sales_orders", "blockers"),
    "blockers": ("blockers", "sales_orders", "work_orders"),
    "finance": ("sales_orders", "blockers"),
    "thread": ("parts", "boms", "work_orders", "sales_orders", "vendors", "vendor_parts"),
    "directspend": ("parts", "boms", "vendors", "vendor_parts"),
    "quotes": ("quotes",),
    "compliance": ("lots", "inspections", "ncrs", "documents"),
    "workforce": ("wf_people", "wf_projects", "wf_allocations", "wf_requests", "wf_baselines"),
}


async def _page_db_context(con, org_id, page: Optional[str]) -> str:
    # Return bounded, organization-scoped rows for the active application page.
    # Table names come only from PAGE_CONTEXT_TABLES.
    tables = PAGE_CONTEXT_TABLES.get((page or "").strip().lower(), ())
    if not tables:
        return ""

    sections = [
        "SERVER DATABASE CONTEXT (Postgres, organization-scoped, authoritative). "
        "This data overrides sample/demo records embedded in the client prompt."
    ]
    for table in tables:
        try:
            rows = await con.fetch(
                f"SELECT to_jsonb(t) - 'org_id' - 'content_text' AS payload "
                f"FROM {table} AS t WHERE org_id=$1 LIMIT 60",
                org_id,
            )
        except Exception:
            # Optional product tables may not be installed for every tenant.
            continue
        if rows:
            payload = [r["payload"] for r in rows]
            sections.append(f"{table.upper()} = {json.dumps(payload, default=str)}")

    if len(sections) == 1:
        return ""
    return "\n".join(sections)[:60000]


@app.post("/api/ai/chat")
async def ai_chat(body: ChatIn, user: dict = Depends(current_user)):
    messages = [{"role": ("assistant" if m.role == "assistant" else "user"), "content": m.content}
                for m in body.messages]
    system = body.system or ""
    question = messages[-1]["content"] if messages else ""
    unlimited = is_unlimited(user)

    async with db.pool().acquire() as con:
        if not unlimited:
            used = await usage_today(con, user["user_id"])
            if used >= settings.free_daily_tokens:
                return {"text": ("You've used all %d free assistant messages for today. "
                                 "Upgrade to ThreadWire Pro for unlimited access from your profile "
                                 "(your name, bottom-left), or check back tomorrow when your free "
                                 "messages reset." % settings.free_daily_tokens),
                        "limit": True, "tokens_used_today": used, "daily_limit": settings.free_daily_tokens}
        try:
            summary = await importer.org_data_summary(con, user["org_id"])
            if summary:
                system = (system + "\n\n" + summary) if system else summary
        except Exception:
            pass
        try:
            csum = await _compliance_context(con, user["org_id"], question)
            if csum:
                system = (system + "\n\n" + csum) if system else csum
        except Exception:
            pass
        try:
            page_context = await _page_db_context(con, user["org_id"], body.page)
            if page_context:
                system = (system + "\n\n" + page_context) if system else page_context
        except Exception:
            pass

    text = await ai_complete(system, messages)
    if not text:
        raise HTTPException(
            status_code=503,
            detail=(
                "AI provider returned no answer. Check AI_MODEL/AI_PROVIDER, "
                "the provider API key, model name, billing/quota, and threadwire-api logs."
            ),
        )

    # Count only successful model responses.
    async with db.pool().acquire() as con:
        await bump_usage(con, user["user_id"], user["org_id"])

    return {"text": text}



# --------------------------------------------------------------------------- #
# thread analysis APIs: supply-chain pegging + ECO impact
# --------------------------------------------------------------------------- #
class ThreadCopilotIn(BaseModel):
    analysis_type: str = "bom"   # bom | eco
    entity_id: str = ""
    question: str = ""
    context: dict = Field(default_factory=dict)


def _iso(v):
    if v is None:
        return None
    return v.isoformat() if hasattr(v, "isoformat") else v


def _num(v):
    if v is None:
        return 0
    try:
        return float(v)
    except Exception:
        return 0


def _r(row):
    if not row:
        return None
    out = {}
    for k, v in dict(row).items():
        if hasattr(v, "isoformat"):
            out[k] = v.isoformat()
        elif hasattr(v, "__float__") and v.__class__.__name__ == "Decimal":
            out[k] = float(v)
        else:
            out[k] = v
    return out


@app.get("/api/thread/bom/search")
async def thread_bom_search(q: str = "", user: dict = Depends(current_user)):
    q = (q or "").strip()
    like = "%" + q.upper() + "%"
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            """
            WITH candidates AS (
              SELECT p.part_number, p.description, p.revision, p.classification, p.commodity,
                     EXISTS (SELECT 1 FROM boms b WHERE b.org_id=p.org_id AND b.parent_part_number=p.part_number) AS has_bom,
                     0 AS rank
                FROM parts p
               WHERE p.org_id=$1
                 AND ($2='' OR upper(p.part_number) LIKE $3 OR upper(coalesce(p.description,'')) LIKE $3)
              UNION
              SELECT b.parent_part_number AS part_number, coalesce(p.description,'') AS description,
                     coalesce(p.revision,'') AS revision, coalesce(p.classification,'') AS classification,
                     coalesce(p.commodity,'') AS commodity, true AS has_bom, 1 AS rank
                FROM boms b
                LEFT JOIN parts p ON p.org_id=b.org_id AND p.part_number=b.parent_part_number
               WHERE b.org_id=$1
                 AND ($2='' OR upper(b.parent_part_number) LIKE $3 OR upper(b.child_part_number) LIKE $3)
            )
            SELECT part_number, max(description) AS description, max(revision) AS revision,
                   max(classification) AS classification, max(commodity) AS commodity,
                   bool_or(has_bom) AS has_bom
              FROM candidates
             GROUP BY part_number
             ORDER BY bool_or(has_bom) DESC, part_number
             LIMIT 25
            """,
            user["org_id"], q, like)
    return {"items": [_r(x) for x in rows]}


@app.get("/api/thread/bom/{part_number}/pegging")
async def thread_bom_pegging(part_number: str, user: dict = Depends(current_user)):
    pn = (part_number or "").strip()
    async with db.pool().acquire() as con:
        root = await con.fetchrow(
            "SELECT part_number, description, revision, classification, commodity, unit_cost FROM parts WHERE org_id=$1 AND part_number=$2",
            user["org_id"], pn)
        bom = await con.fetch(
            """
            SELECT b.parent_part_number, b.child_part_number, b.quantity, b.find_number, b.ref_designators,
                   coalesce(p.description,'') AS description, coalesce(p.revision,'') AS revision,
                   coalesce(p.commodity,'') AS commodity, coalesce(p.unit_cost,0) AS unit_cost
              FROM boms b
              LEFT JOIN parts p ON p.org_id=b.org_id AND p.part_number=b.child_part_number
             WHERE b.org_id=$1 AND b.parent_part_number=$2
             ORDER BY nullif(b.find_number,''), b.child_part_number
            """, user["org_id"], pn)
        root_demand = await con.fetchval(
            """
            SELECT coalesce(sum(coalesce(quantity,0)),0) FROM sales_orders
             WHERE org_id=$1 AND part_number=$2
               AND lower(coalesce(status,'')) NOT IN ('closed','complete','completed','shipped','cancelled','canceled')
            """, user["org_id"], pn)
        if not root_demand:
            root_demand = 1
        inv_rows = await con.fetch(
            """
            SELECT part_number, site, on_hand, allocated, available, safety_stock, inspection_hold, updated_at
              FROM inventory_balances
             WHERE org_id=$1 AND (part_number=$2 OR part_number = ANY($3::text[]))
             ORDER BY part_number, site
            """, user["org_id"], pn, [b["child_part_number"] for b in bom])
        po_rows = await con.fetch(
            """
            SELECT po_number, line_number, part_number, supplier, quantity, open_quantity, due_date, status
              FROM purchase_order_lines
             WHERE org_id=$1 AND (part_number=$2 OR part_number = ANY($3::text[]))
               AND lower(coalesce(status,'')) NOT IN ('closed','complete','completed','cancelled','canceled')
             ORDER BY due_date NULLS LAST, po_number, line_number
            """, user["org_id"], pn, [b["child_part_number"] for b in bom])
        so_rows = await con.fetch(
            """
            SELECT so_number, line_number, customer, part_number, quantity, promise_date, value, status
              FROM sales_orders
             WHERE org_id=$1 AND (part_number=$2 OR part_number = ANY($3::text[]))
               AND lower(coalesce(status,'')) NOT IN ('closed','complete','completed','shipped','cancelled','canceled')
             ORDER BY promise_date NULLS LAST, so_number, line_number
            """, user["org_id"], pn, [b["child_part_number"] for b in bom])

    inv_by_part = {}
    for r in inv_rows:
        d = inv_by_part.setdefault(r["part_number"], {"on_hand": 0, "allocated": 0, "available": 0, "safety_stock": 0, "inspection_hold": 0, "sites": []})
        d["on_hand"] += _num(r["on_hand"])
        d["allocated"] += _num(r["allocated"])
        d["available"] += _num(r["available"])
        d["safety_stock"] += _num(r["safety_stock"])
        d["inspection_hold"] += _num(r["inspection_hold"])
        d["sites"].append(_r(r))
    inbound_by_part = {}
    for p in po_rows:
        inbound_by_part[p["part_number"]] = inbound_by_part.get(p["part_number"], 0) + _num(p["open_quantity"] or p["quantity"])

    bom_tree = []
    gaps = []
    hard_pegs = []
    soft_pegs = []
    risk_triage = []
    for b in bom:
        child = b["child_part_number"]
        required = _num(root_demand) * _num(b["quantity"])
        inv = inv_by_part.get(child, {"on_hand": 0, "allocated": 0, "available": 0, "safety_stock": 0, "inspection_hold": 0, "sites": []})
        inbound = inbound_by_part.get(child, 0)
        gap = max(required - inv["available"] - inbound, 0)
        tone = "red" if gap > 0 else "amber" if inv["available"] < required else "green"
        bom_tree.append({
            "part_number": child,
            "description": b["description"],
            "revision": b["revision"],
            "qty_per": _num(b["quantity"]),
            "find_number": b["find_number"],
            "ref_designators": b["ref_designators"],
            "required_qty": required,
            "on_hand": inv["on_hand"],
            "available": inv["available"],
            "allocated": inv["allocated"],
            "inbound": inbound,
            "gap": gap,
            "tone": tone,
        })
        if inv["available"] > 0:
            hard_pegs.append({"part_number": child, "source": "Inventory", "pegged_qty": min(inv["available"], required), "demand": pn, "confidence": "hard", "date": None})
        for p in po_rows:
            if p["part_number"] == child:
                soft_pegs.append({"part_number": child, "source": p["po_number"], "supplier": p["supplier"], "pegged_qty": _num(p["open_quantity"] or p["quantity"]), "confidence": "soft", "date": _iso(p["due_date"]), "status": p["status"]})
        if gap > 0:
            gaps.append({"part_number": child, "short_qty": gap, "risk": "high", "recommendation": "expedite PO, substitute approved alt, or re-promise impacted demand"})
        risk_triage.append({"part_number": child, "issue": "coverage gap" if gap else "covered", "severity": "high" if gap else "low", "exposure_qty": gap, "next_action": "review buyer plan" if gap else "monitor"})

    demand_supply_buckets = []
    for s in so_rows:
        demand_supply_buckets.append({"date": _iso(s["promise_date"]), "type": "demand", "ref": f"{s['so_number']}-L{s['line_number']}", "part_number": s["part_number"], "qty": _num(s["quantity"]), "customer": s["customer"]})
    for p in po_rows:
        demand_supply_buckets.append({"date": _iso(p["due_date"]), "type": "supply", "ref": f"{p['po_number']}-L{p['line_number']}", "part_number": p["part_number"], "qty": _num(p["open_quantity"] or p["quantity"]), "supplier": p["supplier"]})
    demand_supply_buckets.sort(key=lambda x: (x["date"] or "9999-12-31", x["type"]))

    selected = bom_tree[0]["part_number"] if bom_tree else pn
    return {
        "part": _r(root) or {"part_number": pn, "description": ""},
        "root_demand": _num(root_demand),
        "selected_part": selected,
        "bom_tree": bom_tree,
        "inventory": inv_by_part,
        "demand_supply_buckets": demand_supply_buckets,
        "hard_pegs": hard_pegs,
        "soft_pegs": soft_pegs,
        "gaps": gaps,
        "risk_triage": risk_triage,
    }


@app.get("/api/thread/eco/search")
async def thread_eco_search(q: str = "", user: dict = Depends(current_user)):
    q = (q or "").strip()
    like = "%" + q.upper() + "%"
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            """
            SELECT eco_number, title, status, owner, effective_date, created_at
              FROM eco_changes
             WHERE org_id=$1
               AND ($2='' OR upper(eco_number) LIKE $3 OR upper(coalesce(title,'')) LIKE $3 OR upper(coalesce(owner,'')) LIKE $3)
             ORDER BY created_at DESC
             LIMIT 25
            """, user["org_id"], q, like)
    return {"items": [_r(x) for x in rows]}


@app.get("/api/thread/eco/{eco_number}/impact")
async def thread_eco_impact(eco_number: str, user: dict = Depends(current_user)):
    eco = (eco_number or "").strip()
    async with db.pool().acquire() as con:
        change = await con.fetchrow("SELECT * FROM eco_changes WHERE org_id=$1 AND eco_number=$2", user["org_id"], eco)
        items = await con.fetch("SELECT * FROM eco_affected_items WHERE org_id=$1 AND eco_number=$2 ORDER BY part_number", user["org_id"], eco)
        drawings = await con.fetch("SELECT * FROM eco_affected_drawings WHERE org_id=$1 AND eco_number=$2 ORDER BY drawing_number", user["org_id"], eco)
        tasks = await con.fetch("SELECT * FROM eco_ims_tasks WHERE org_id=$1 AND eco_number=$2 ORDER BY due_date NULLS LAST, task_number", user["org_id"], eco)
        orphan = await con.fetch("SELECT * FROM eco_orphan_exposure WHERE org_id=$1 AND eco_number=$2 ORDER BY exposure_value DESC NULLS LAST", user["org_id"], eco)
        part_list = [x["part_number"] for x in items]
        so = await con.fetch(
            """
            SELECT so_number, line_number, customer, part_number, quantity, promise_date, value, status
              FROM sales_orders
             WHERE org_id=$1 AND part_number = ANY($2::text[])
               AND lower(coalesce(status,'')) NOT IN ('closed','complete','completed','shipped','cancelled','canceled')
             ORDER BY promise_date NULLS LAST
            """, user["org_id"], part_list)
    orphan_total = sum(_num(x["exposure_value"]) for x in orphan)
    open_tasks = sum(1 for x in tasks if (x["status"] or "").lower() not in ("closed", "complete", "completed", "done"))
    sales_exposure = sum(_num(x["value"]) for x in so)
    return {
        "eco": _r(change) or {"eco_number": eco, "title": "", "status": ""},
        "affected_items": [_r(x) for x in items],
        "affected_drawings": [_r(x) for x in drawings],
        "ims_tasks": [_r(x) for x in tasks],
        "orphan_inventory": [_r(x) for x in orphan],
        "schedule_slip_risks": [_r(x) for x in so],
        "program_rollup": [
            {"metric": "Affected parts", "value": len(items), "tone": "blue"},
            {"metric": "Open IMS tasks", "value": open_tasks, "tone": "amber" if open_tasks else "green"},
            {"metric": "Orphan inventory exposure", "value": orphan_total, "tone": "red" if orphan_total else "green"},
            {"metric": "Open order exposure", "value": sales_exposure, "tone": "amber" if sales_exposure else "green"},
        ],
    }


@app.post("/api/thread/copilot")
async def thread_copilot(body: ThreadCopilotIn, user: dict = Depends(current_user)):
    system = (
        "You are Threadwire's manufacturing digital-thread analyst. Be concise, practical, and grounded. "
        "Explain hard pegs, soft pegs, shortages, ECO orphan inventory, and schedule exposure. "
        "Do not invent facts beyond the provided JSON context."
    )
    messages = [{"role": "user", "content": "Question: %s\n\nContext JSON:\n%s" % (body.question, json.dumps(body.context, default=str)[:12000])}]
    async with db.pool().acquire() as con:
        await bump_usage(con, user["user_id"], user["org_id"])
    text = await ai_complete(system, messages)
    return {"text": text}


# --------------------------------------------------------------------------- #
# billing (Stripe) + usage
# --------------------------------------------------------------------------- #
class CheckoutIn(BaseModel):
    plan: str  # "pro" | "enterprise"


@app.post("/api/billing/checkout")
async def billing_checkout(body: CheckoutIn, user: dict = Depends(current_user)):
    base = settings.app_base_url.rstrip("/")
    success = base + "/?billing=success&session_id={CHECKOUT_SESSION_ID}"
    cancel = base + "/?billing=cancel"
    if body.plan == "pro":
        price = settings.stripe_price_pro
    elif body.plan == "enterprise":
        if user["role"] not in ("org_admin", "superadmin"):
            raise HTTPException(403, "Only an org admin can purchase Enterprise")
        price = settings.stripe_price_enterprise
    else:
        raise HTTPException(400, "Unknown plan")
    if not settings.stripe_secret_key or not price:
        raise HTTPException(400, "Billing is not configured on the server")
    meta = {"plan": body.plan, "user_id": str(user["user_id"]), "org_id": str(user["org_id"])}
    sess = await billing.create_checkout(price, success, cancel,
                                         customer_email=user["email"],
                                         client_ref=str(user["user_id"]), metadata=meta)
    if not sess or not sess.get("url"):
        raise HTTPException(502, "Could not start checkout")
    return {"url": sess["url"]}


@app.get("/api/billing/catalog")
async def billing_catalog(user: dict = Depends(current_user)):
    """The product × tier price matrix + this company's current selection."""
    tiers = []
    for key, t in settings.TIERS.items():
        tiers.append({"key": key, "label": t["label"], "seats": t["seats"],
                      "rate": t["rate"], "monthly": round(t["seats"] * t["rate"], 2)})
    products = []
    for p in settings.PRODUCTS:
        configured = {tk: bool(settings.product_price_id(p, tk)) for tk in settings.TIERS}
        products.append({"key": p, "configured": configured})
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "SELECT products, product_tiers FROM organizations WHERE id=$1", user["org_id"])
    current = {}
    if row and row["product_tiers"]:
        current = row["product_tiers"] if isinstance(row["product_tiers"], dict) else json.loads(row["product_tiers"])
    return {"products": products, "tiers": tiers,
            "current_tiers": current,
            "current_products": list((row and row["products"]) or []),
            "billing_configured": bool(settings.stripe_secret_key)}


class SubscribeItem(BaseModel):
    product: str
    tier: str


class SubscribeIn(BaseModel):
    items: List[SubscribeItem]


@app.post("/api/billing/subscribe")
async def billing_subscribe(body: SubscribeIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only a company admin can manage subscriptions")
    if not settings.stripe_secret_key:
        raise HTTPException(400, "Billing is not configured on the server")
    # de-dupe to one tier per product; validate keys
    chosen = {}
    for it in body.items:
        if it.product not in settings.PRODUCTS or it.tier not in settings.TIERS:
            raise HTTPException(400, "Unknown product or tier: %s/%s" % (it.product, it.tier))
        chosen[it.product] = it.tier
    if not chosen:
        raise HTTPException(400, "Select at least one product")
    line_items, tiermap = [], {}
    for product, tier in chosen.items():
        price = settings.product_price_id(product, tier)
        if not price:
            raise HTTPException(400, "No Stripe price configured for %s/%s" % (product, tier))
        line_items.append({"price": price, "quantity": settings.TIERS[tier]["seats"]})
        tiermap[product] = tier
    base = settings.app_base_url.rstrip("/")
    success = base + "/?billing=success&session_id={CHECKOUT_SESSION_ID}"
    cancel = base + "/?billing=cancel"
    meta = {"kind": "products", "org_id": str(user["org_id"]),
            "user_id": str(user["user_id"]), "tiers": json.dumps(tiermap)}
    sess = await billing.create_checkout_multi(line_items, success, cancel,
                                               customer_email=user["email"],
                                               client_ref=str(user["user_id"]), metadata=meta)
    if not sess or not sess.get("url"):
        raise HTTPException(502, "Could not start checkout")
    return {"url": sess["url"]}


@app.get("/api/billing/confirm")
async def billing_confirm(session_id: str, user: dict = Depends(current_user)):
    sess = await billing.retrieve_session(session_id)
    if not sess:
        raise HTTPException(400, "Could not verify the checkout session")
    paid = sess.get("payment_status") == "paid" or sess.get("status") == "complete"
    if not paid:
        return {"ok": False, "status": sess.get("status")}
    meta = sess.get("metadata") or {}
    plan = meta.get("plan")
    customer = sess.get("customer")
    sub = sess.get("subscription")

    # Product subscription checkout (Delivery / Workforce / Requirements tiers)
    if meta.get("kind") == "products":
        if meta.get("org_id") != str(user["org_id"]) or user["role"] not in ("org_admin", "superadmin"):
            raise HTTPException(403, "This checkout session does not belong to your company")
        try:
            tiers = json.loads(meta.get("tiers") or "{}")
        except Exception:
            tiers = {}
        tiers = {p: t for p, t in tiers.items()
                 if p in settings.PRODUCTS and t in settings.TIERS}
        products = [p for p in settings.PRODUCTS if p in tiers]
        async with db.pool().acquire() as con:
            await con.execute(
                "UPDATE organizations SET products=$2, product_tiers=$3::jsonb, "
                "stripe_customer_id=COALESCE($4, stripe_customer_id), "
                "stripe_subscription_id=$5 WHERE id=$1",
                user["org_id"], products, json.dumps(tiers), customer, sub)
        return {"ok": True, "kind": "products", "products": products, "tiers": tiers}

    async with db.pool().acquire() as con:
        if plan == "pro" and meta.get("user_id") == str(user["user_id"]):
            await con.execute(
                "UPDATE users SET plan='pro', plan_status='active', stripe_customer_id=$2, "
                "stripe_subscription_id=$3 WHERE id=$1", user["user_id"], customer, sub)
        elif plan == "enterprise" and user["role"] in ("org_admin", "superadmin") \
                and meta.get("org_id") == str(user["org_id"]):
            await con.execute(
                "UPDATE organizations SET enterprise=true, enterprise_status='active', "
                "stripe_customer_id=$2, stripe_subscription_id=$3 WHERE id=$1",
                user["org_id"], customer, sub)
        else:
            raise HTTPException(403, "This checkout session does not belong to your account")
    return {"ok": True, "plan": plan}


@app.post("/api/billing/portal")
async def billing_portal(user: dict = Depends(current_user)):
    base = settings.app_base_url.rstrip("/")
    cust = None
    if user["role"] in ("org_admin", "superadmin") and user.get("enterprise"):
        cust = user.get("org_stripe_customer_id")
    if not cust:
        cust = user.get("stripe_customer_id")
    if not cust:
        raise HTTPException(400, "No active subscription to manage")
    url = await billing.create_portal(cust, base + "/")
    if not url:
        raise HTTPException(502, "Could not open the billing portal")
    return {"url": url}


@app.get("/api/admin/usage")
async def admin_usage(user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    async with db.pool().acquire() as con:
        org = await con.fetchrow(
            "SELECT products, product_tiers, plan, storage_limit_gb FROM organizations WHERE id=$1", user["org_id"])
        company_plan_info = plan_info(org and org["plan"], org and org["storage_limit_gb"])
        company_plan_info["users_used"] = await seats_used(con, user["org_id"])
        company_plan_info["storage_used_bytes"] = await storage_used_bytes(con, user["org_id"])
        rows = await con.fetch(
            "SELECT u.id, u.email, u.full_name, u.role, u.plan, u.is_active, u.approval_status, "
            "u.license_assigned, u.workforce_role, u.workforce_discipline, "
            "u.product_grants, u.product_restrictions, u.mfa_enabled, "
            "COALESCE(d.tokens,0) AS tokens_today "
            "FROM users u LEFT JOIN usage_daily d "
            "ON d.user_id = u.id AND d.usage_date = CURRENT_DATE "
            "WHERE u.org_id = $1 AND u.portal_customer IS NULL "
            "ORDER BY u.full_name NULLS LAST, u.email",
            user["org_id"],
        )
        try:
            workforce_people_count = await con.fetchval(
                "SELECT count(*) FROM wf_people WHERE org_id=$1",
                user["org_id"],
            )
        except Exception:
            # Keep User Management usable even before the optional Workforce
            # migration is installed.
            workforce_people_count = 0
    ent = bool(user.get("enterprise"))
    company_products = list((org and org["products"]) or [])
    _pt = (org and org["product_tiers"]) or {}
    if not isinstance(_pt, dict):
        try: _pt = json.loads(_pt)
        except Exception: _pt = {}
    base = set(company_products)
    members = []
    alloc_counts = {p: 0 for p in settings.PRODUCTS}
    for r in rows:
        grants = set(r["product_grants"] or [])
        restrict = set(r["product_restrictions"] or [])
        eff = [p for p in settings.PRODUCTS if p in ((base | grants) - restrict)]
        for p in eff:
            if p in alloc_counts:
                alloc_counts[p] += 1
        members.append({
            "id": str(r["id"]),
            "email": r["email"],
            "full_name": r["full_name"],
            "role": r["role"],
            "is_active": bool(r["is_active"]),
            "license_assigned": bool(r["license_assigned"]),
            "approval_status": r["approval_status"],
            "two_step": bool(r["mfa_enabled"]),
            "workforce_role": r["workforce_role"] or "viewer",
            "workforce_discipline": r["workforce_discipline"],
            "products": eff,
            "product_grants": list(r["product_grants"] or []),
            "product_restrictions": list(r["product_restrictions"] or []),
            "plan": "enterprise" if ent else (r["plan"] or "free"),
            "tokens_today": r["tokens_today"],
            "unlimited": bool(r["license_assigned"]) and (
                ent or r["plan"] == "pro"
            ),
        })
    product_tiers = {}
    for p in settings.PRODUCTS:
        tk = _pt.get(p)
        if p in base or tk:
            seats = settings.TIERS.get(tk, {}).get("seats") if tk else None
            product_tiers[p] = {"tier": tk, "seats": seats,
                                "label": settings.TIERS.get(tk, {}).get("label") if tk else None,
                                "allocated": alloc_counts.get(p, 0)}
    return {
        "enterprise": ent,
        "company_plan": company_plan_info,
        "pending_count": sum(1 for m in members if m["approval_status"] == "pending"),
        "free_limit": settings.free_daily_tokens,
        "members": members,
        "company_products": company_products,
        "product_tiers": product_tiers,
        "account_count": len(members),
        "active_account_count": sum(1 for m in members if m["is_active"]),
        "licensed_count": sum(1 for m in members if m["license_assigned"]),
        "workforce_people_count": int(workforce_people_count or 0),
    }


@app.patch("/api/admin/members/{member_id}")
async def update_member(
    member_id: str,
    body: dict,
    user: dict = Depends(current_user),
):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")

    allowed = {
        "is_active",
        "license_assigned",
        "workforce_role",
        "workforce_discipline",
    }
    unknown = set(body) - allowed
    if unknown:
        raise HTTPException(
            400,
            "Unsupported member fields: " + ", ".join(sorted(unknown)),
        )
    if not body:
        raise HTTPException(400, "Nothing to update")

    try:
        member_uuid = uuid.UUID(member_id)
    except ValueError:
        raise HTTPException(400, "Invalid member id")

    async with db.pool().acquire() as con:
        async with con.transaction():
            target = await con.fetchrow(
                "SELECT id, role, is_active, license_assigned, approval_status, "
                "workforce_role, workforce_discipline "
                "FROM users WHERE id=$1 AND org_id=$2 AND portal_customer IS NULL",
                member_uuid,
                user["org_id"],
            )
            if not target:
                raise HTTPException(404, "Member not found")

            is_active = (
                bool(body["is_active"])
                if "is_active" in body
                else bool(target["is_active"])
            )
            license_assigned = (
                bool(body["license_assigned"])
                if "license_assigned" in body
                else bool(target["license_assigned"])
            )
            workforce_role = (
                str(body["workforce_role"]).strip().lower()
                if "workforce_role" in body
                else (target["workforce_role"] or "viewer")
            )
            if workforce_role not in WORKFORCE_ROLES:
                raise HTTPException(400, "Unknown Workforce role")

            raw_scope = (
                body.get("workforce_discipline")
                if "workforce_discipline" in body
                else target["workforce_discipline"]
            )
            workforce_discipline = (
                str(raw_scope).strip().upper()
                if raw_scope not in (None, "")
                else None
            )
            if workforce_discipline and workforce_discipline not in WORKFORCE_DISCIPLINES:
                raise HTTPException(400, "Unknown Workforce discipline")
            if workforce_role != "discipline_manager":
                workforce_discipline = None

            protected_admin = target["role"] in ("org_admin", "superadmin")
            is_self = target["id"] == user["user_id"]
            if (protected_admin or is_self) and not is_active:
                raise HTTPException(400, "Administrators cannot disable this account")
            if (protected_admin or is_self) and not license_assigned:
                raise HTTPException(400, "Administrators must retain a license seat")

            counted_before = bool(target["is_active"]) and bool(target["license_assigned"]) \
                and target["approval_status"] == "approved"
            counted_after = is_active and license_assigned and target["approval_status"] == "approved"
            if counted_after and not counted_before:
                await ensure_seat(con, user["org_id"], exclude_user=member_uuid)

            await con.execute(
                "UPDATE users SET is_active=$1, license_assigned=$2, "
                "workforce_role=$3, workforce_discipline=$4 WHERE id=$5",
                is_active,
                license_assigned,
                workforce_role,
                workforce_discipline,
                member_uuid,
            )

            if not is_active or not license_assigned:
                await con.execute(
                    "DELETE FROM sessions WHERE user_id=$1",
                    member_uuid,
                )

    return {
        "ok": True,
        "id": member_id,
        "is_active": is_active,
        "license_assigned": license_assigned,
        "workforce_role": workforce_role,
        "workforce_discipline": workforce_discipline,
    }


class ApprovalIn(BaseModel):
    approve: bool


@app.post("/api/admin/members/{member_id}/approval")
async def approve_member(member_id: str, body: ApprovalIn, user: dict = Depends(current_user)):
    """Approve or decline someone who signed up asking to join this company.
    Declining removes the request so that email can be used elsewhere."""
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    try:
        member_uuid = uuid.UUID(member_id)
    except ValueError:
        raise HTTPException(400, "Invalid member id")
    async with db.pool().acquire() as con:
        async with con.transaction():
            target = await con.fetchrow(
                "SELECT id, approval_status FROM users WHERE id=$1 AND org_id=$2 AND portal_customer IS NULL FOR UPDATE",
                member_uuid, user["org_id"])
            if not target:
                raise HTTPException(404, "Member not found")
            if target["approval_status"] != "pending":
                raise HTTPException(409, "This person isn't waiting for approval")
            if body.approve:
                await ensure_seat(con, user["org_id"], exclude_user=member_uuid)
                await con.execute("UPDATE users SET approval_status='approved' WHERE id=$1", member_uuid)
                return {"ok": True, "id": member_id, "approval_status": "approved"}
            await con.execute("DELETE FROM sessions WHERE user_id=$1", member_uuid)
            try:
                async with con.transaction():
                    await con.execute("DELETE FROM users WHERE id=$1", member_uuid)
                removed = True
            except Exception:
                # Something already points at this account; keep it switched off.
                await con.execute("UPDATE users SET is_active=false WHERE id=$1", member_uuid)
                removed = False
    return {"ok": True, "id": member_id, "approval_status": "declined", "removed": removed}


@app.get("/api/plan")
async def company_plan(user: dict = Depends(current_user)):
    """The company's plan with users and storage used, for any signed-in member."""
    async with db.pool().acquire() as con:
        org = await con.fetchrow("SELECT plan, storage_limit_gb FROM organizations WHERE id=$1", user["org_id"])
        used = await seats_used(con, user["org_id"])
        pending = await con.fetchval(
            "SELECT count(*) FROM users WHERE org_id=$1 AND approval_status='pending' AND portal_customer IS NULL", user["org_id"])
        stored = await storage_used_bytes(con, user["org_id"])
    info = plan_info(org and org["plan"], org and org["storage_limit_gb"])
    info.update({"users_used": used, "pending_requests": int(pending or 0), "storage_used_bytes": stored})
    return info


class AllocationIn(BaseModel):
    product: str
    allocated: bool


@app.put("/api/admin/members/{member_id}/allocation")
async def set_member_allocation(member_id: str, body: AllocationIn, user: dict = Depends(current_user)):
    """Customer-admin: allocate/deallocate a product seat to one user, within the
    company's purchased seat cap for that product. Works via per-user grants /
    restrictions relative to the company baseline."""
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    product = body.product
    if product not in settings.PRODUCTS:
        raise HTTPException(400, "Unknown product")
    try:
        member_uuid = uuid.UUID(member_id)
    except ValueError:
        raise HTTPException(400, "Invalid member id")

    async with db.pool().acquire() as con:
        async with con.transaction():
            org = await con.fetchrow(
                "SELECT products, product_tiers FROM organizations WHERE id=$1", user["org_id"])
            base = set((org and org["products"]) or [])
            if product not in base:
                raise HTTPException(400, "Your company isn't subscribed to this product")
            _pt = (org and org["product_tiers"]) or {}
            if not isinstance(_pt, dict):
                try: _pt = json.loads(_pt)
                except Exception: _pt = {}
            # One company plan covers every product (migration 026), so a
            # product no longer has its own seat cap; the plan's user limit
            # is enforced when someone is turned on or joins.
            cap = None

            target = await con.fetchrow(
                "SELECT id, product_grants, product_restrictions FROM users WHERE id=$1 AND org_id=$2 "
                "AND portal_customer IS NULL",
                member_uuid, user["org_id"])
            if not target:
                raise HTTPException(404, "Member not found")
            grants = set(target["product_grants"] or [])
            restrict = set(target["product_restrictions"] or [])

            if body.allocated:
                # turn ON: ensure not restricted (baseline already grants it)
                restrict.discard(product)
                grants.discard(product)  # baseline covers it; keep grants clean
                # enforce seat cap across the org (count effective allocations)
                if cap is not None:
                    cnt = await con.fetchval(
                        "SELECT count(*) FROM users u WHERE u.org_id=$1 "
                        "AND ($2 = ANY(u.product_grants) OR ($3 AND NOT ($2 = ANY(u.product_restrictions)))) "
                        "AND u.id <> $4",
                        user["org_id"], product, product in base, member_uuid)
                    if (cnt or 0) + 1 > cap:
                        raise HTTPException(400, "Seat cap reached for %s (%d). Upgrade the tier to allocate more." % (product, cap))
            else:
                # turn OFF: restrict it (baseline would otherwise grant it)
                grants.discard(product)
                restrict.add(product)

            await con.execute(
                "UPDATE users SET product_grants=$2, product_restrictions=$3 WHERE id=$1",
                member_uuid, [p for p in settings.PRODUCTS if p in grants],
                [p for p in settings.PRODUCTS if p in restrict])
    return {"ok": True, "product": product, "allocated": body.allocated}


class SourceImportIn(BaseModel):
    source: str          # "odoo" | "mrpeasy"
    entity: str          # "parts" | "vendors" | etc.
    base_url: str = ""
    api_key: str = ""
    db_name: str = ""    # Odoo only
    username: str = ""   # Odoo only


@app.post("/api/import/source")
async def import_from_source(body: SourceImportIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")

    rows = []
    error = None

    try:
        if body.source == "odoo":
            # Odoo JSON-RPC — publicly documented at https://www.odoo.com/documentation/17.0/developer/reference/external_api.html
            import urllib.request, json as _json
            base = body.base_url.rstrip("/")
            db, user_od, key = body.db_name, body.username, body.api_key

            # Authenticate
            auth_payload = _json.dumps({"jsonrpc":"2.0","method":"call","params":{
                "service":"common","method":"authenticate",
                "args":[db, user_od, key, {}]}}).encode()
            req = urllib.request.Request(f"{base}/jsonrpc", data=auth_payload,
                                         headers={"Content-Type":"application/json"})
            uid = _json.loads(urllib.request.urlopen(req, timeout=10).read())["result"]
            if not uid:
                raise ValueError("Odoo authentication failed — check URL, database, username and API key")

            def odoo_search_read(model, domain, fields):
                payload = _json.dumps({"jsonrpc":"2.0","method":"call","params":{
                    "service":"object","method":"execute_kw",
                    "args":[db, uid, key, model, "search_read", [domain], {"fields": fields, "limit": 2000}]
                }}).encode()
                r = urllib.request.Request(f"{base}/jsonrpc", data=payload,
                                           headers={"Content-Type":"application/json"})
                return _json.loads(urllib.request.urlopen(r, timeout=15).read())["result"]

            entity_map = {
                "parts":        ("product.template", [], ["default_code","name","type","list_price","standard_price","uom_id"]),
                "vendors":      ("res.partner",       [["supplier_rank",">",0]], ["name","email","phone","website","street","city","country_id"]),
                "vendor_parts": ("product.supplierinfo",[], ["product_tmpl_id","partner_id","price","delay","min_qty","product_code"]),
                "work_orders":  ("mrp.production",    [], ["name","product_id","product_qty","date_planned_start","date_planned_finished","state"]),
                "sales_orders": ("sale.order",        [["state","not in",["cancel","draft"]]], ["name","partner_id","date_order","commitment_date","amount_total","state"]),
                "customers":    ("res.partner",       [["customer_rank",">",0]], ["name","email","phone","website","street","city","country_id"]),
                "operators":    ("res.users",         [["active","=",True]], ["name","email","login","groups_id"]),
            }
            if body.entity not in entity_map:
                raise ValueError(f"Unsupported entity: {body.entity}")
            model, domain, fields = entity_map[body.entity]
            rows = odoo_search_read(model, domain, fields)

        elif body.source == "mrpeasy":
            # MRPeasy REST API — documented at https://www.mrpeasy.com/help/api/
            import urllib.request, json as _json
            base = "https://app.mrpeasy.com/rest/v1"
            headers = {"Authorization": f"Bearer {body.api_key}", "Content-Type": "application/json"}
            entity_map = {
                "parts":        "items",
                "vendors":      "suppliers",
                "vendor_parts": "supplier-items",
                "work_orders":  "manufacturing-orders",
                "sales_orders": "customer-orders",
                "customers":    "customers",
                "operators":    "users",
            }
            if body.entity not in entity_map:
                raise ValueError(f"Unsupported entity: {body.entity}")
            endpoint = entity_map[body.entity]
            req = urllib.request.Request(f"{base}/{endpoint}?per_page=500", headers=headers)
            resp = urllib.request.urlopen(req, timeout=15).read()
            data = _json.loads(resp)
            rows = data if isinstance(data, list) else data.get("data", data.get("items", []))

        else:
            raise ValueError(f"Unsupported source: {body.source}. Supported: odoo, mrpeasy")

    except Exception as e:
        error = str(e)

    if error:
        return {"ok": False, "error": error, "rows": [], "count": 0}
    return {"ok": True, "rows": rows[:500], "count": len(rows), "error": None}




async def _downgrade_subscription(con, sub_id):
    """Revoke access tied to a Stripe subscription (Pro user or Enterprise org)."""
    if not sub_id:
        return
    await con.execute(
        "UPDATE users SET plan='free', plan_status='canceled' WHERE stripe_subscription_id = $1", sub_id)
    await con.execute(
        "UPDATE organizations SET enterprise=false, enterprise_status='canceled' WHERE stripe_subscription_id = $1", sub_id)


@app.post("/api/billing/webhook")
async def billing_webhook(request: Request):
    """Stripe → us. Verifies signature, then keeps plans in sync on cancel/lapse.
    Not authenticated (called by Stripe), so signature verification is the gate."""
    secret = settings.stripe_webhook_secret
    raw = await request.body()
    if not secret:
        raise HTTPException(400, "Webhook signing secret not configured")
    sig = request.headers.get("stripe-signature", "")
    if not billing.verify_signature(raw, sig, secret):
        raise HTTPException(400, "Invalid signature")
    try:
        event = json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Bad payload")

    etype = event.get("type", "")
    obj = (event.get("data") or {}).get("object") or {}
    async with db.pool().acquire() as con:
        if etype == "customer.subscription.deleted":
            await _downgrade_subscription(con, obj.get("id"))
        elif etype == "customer.subscription.updated":
            if obj.get("status") in ("canceled", "unpaid", "incomplete_expired"):
                await _downgrade_subscription(con, obj.get("id"))
            elif obj.get("cancel_at_period_end"):
                # scheduled to cancel — keep access until period end, just note status
                sid = obj.get("id")
                await con.execute("UPDATE users SET plan_status='canceling' WHERE stripe_subscription_id=$1", sid)
                await con.execute("UPDATE organizations SET enterprise_status='canceling' WHERE stripe_subscription_id=$1", sid)
        elif etype == "invoice.payment_failed":
            sid = obj.get("subscription")
            if sid:
                await con.execute("UPDATE users SET plan_status='past_due' WHERE stripe_subscription_id=$1", sid)
                await con.execute("UPDATE organizations SET enterprise_status='past_due' WHERE stripe_subscription_id=$1", sid)
    return {"received": True}


# --------------------------------------------------------------------------- #
# CSV data import (org admin only)
# --------------------------------------------------------------------------- #
class ImportIn(BaseModel):
    csv: str = Field(min_length=1, max_length=4_000_000)


@app.get("/api/import/entities")
async def import_entities(user: dict = Depends(current_user)):
    return importer.entities_meta()


@app.get("/api/import/sample/{entity}")
async def import_sample(entity: str, user: dict = Depends(current_user)):
    if entity not in importer.SPEC:
        raise HTTPException(404, "Unknown entity")
    text = importer.sample_csv(entity)
    return Response(content=text, media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="%s_sample.csv"' % entity})


@app.post("/api/import/{entity}")
async def import_csv(entity: str, body: ImportIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only an org admin can import data")
    if entity not in importer.SPEC:
        raise HTTPException(404, "Unknown entity")
    rows, headers = importer.parse_csv(body.csv)
    if not rows:
        raise HTTPException(400, "No data rows found (need a header row plus at least one record)")
    async with db.pool().acquire() as con:
        result = await importer.do_import(con, user["org_id"], entity, rows)
        await con.execute(
            "INSERT INTO import_events (org_id, entity, inserted, updated, errors, by_user) "
            "VALUES ($1,$2,$3,$4,$5,$6)",
            user["org_id"], entity, result["inserted"], result["updated"],
            result["error_count"], user["user_id"])
    return result


@app.get("/api/events")
async def list_events(limit: int = 20, user: dict = Depends(current_user)):
    limit = max(1, min(limit, 100))
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT entity, inserted, updated, errors, created_at FROM import_events "
            "WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2", user["org_id"], limit)
    return [dict(r) for r in rows]


# --------------------------------------------------------------------------- #
# digital-thread reads (members drive the UI from these tables)
# --------------------------------------------------------------------------- #
@app.get("/api/sales_orders")
async def get_sales_orders(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT so_number, line_number, customer, site, promise_date, revised_promise_date, part_number, quantity, value, status, "
            "ship_date, qty_shipped, promise_changed_by, promise_changed_at, status_changed_by, status_changed_at "
            "FROM sales_orders WHERE org_id = $1 "
            "ORDER BY COALESCE(revised_promise_date, promise_date) NULLS LAST, so_number, line_number", user["org_id"])
    out = []
    for r in rows:
        out.append({
            "so_number": r["so_number"], "line_number": r["line_number"] or 10,
            "customer": r["customer"], "site": r["site"] or "",
            "promise_date": r["promise_date"].isoformat() if r["promise_date"] else None,
            "revised_promise_date": r["revised_promise_date"].isoformat() if r["revised_promise_date"] else None,
            "part_number": r["part_number"] or "",
            "quantity": float(r["quantity"]) if r["quantity"] is not None else 0,
            "value": float(r["value"]) if r["value"] is not None else 0,
            "status": r["status"] or "",
            "ship_date": r["ship_date"].isoformat() if r["ship_date"] else None,
            "qty_shipped": float(r["qty_shipped"]) if r["qty_shipped"] is not None else 0,
            "promise_changed_by": r["promise_changed_by"], "status_changed_by": r["status_changed_by"],
            "promise_changed_at": r["promise_changed_at"].isoformat() if r["promise_changed_at"] else None,
            "status_changed_at": r["status_changed_at"].isoformat() if r["status_changed_at"] else None,
        })
    return out


class SOLineEdit(BaseModel):
    revised_promise_date: Optional[str] = None  # YYYY-MM-DD, or "" to clear the revision
    status: Optional[str] = None
    ship_date: Optional[str] = None


def _parse_date(s):
    if s is None or s == "":
        return None
    return datetime.strptime(s.strip(), "%Y-%m-%d").date()


@app.patch("/api/sales_orders/{so_number}/{line_number}")
async def edit_sales_order_line(so_number: str, line_number: int, body: SOLineEdit,
                                user: dict = Depends(current_user)):
    who = user.get("full_name") or user["email"]
    async with db.pool().acquire() as con:
        cur = await con.fetchrow(
            "SELECT revised_promise_date, status FROM sales_orders "
            "WHERE org_id=$1 AND so_number=$2 AND line_number=$3", user["org_id"], so_number, line_number)
        if not cur:
            raise HTTPException(404, "Order line not found")
        # WHERE params occupy $1..$3; SET params must number from $4 onward,
        # so seed args with the WHERE values before appending SET values.
        sets, args, changed = [], [user["org_id"], so_number, line_number], []
        if body.revised_promise_date is not None:
            newd = _parse_date(body.revised_promise_date)
            if newd != cur["revised_promise_date"]:
                args.append(newd); sets.append("revised_promise_date=$%d" % (len(args)))
                args.append(who); sets.append("promise_changed_by=$%d" % (len(args)))
                sets.append("promise_changed_at=now()")
                changed.append("revised promise %s→%s" % (cur["revised_promise_date"] or "—", newd or "—"))
        if body.status is not None and body.status != (cur["status"] or ""):
            args.append(body.status); sets.append("status=$%d" % (len(args)))
            args.append(who); sets.append("status_changed_by=$%d" % (len(args)))
            sets.append("status_changed_at=now()")
            changed.append("status %s→%s" % (cur["status"] or "—", body.status or "—"))
        if body.ship_date is not None:
            args.append(_parse_date(body.ship_date)); sets.append("ship_date=$%d" % (len(args)))
        if not sets:
            return {"changed": False}
        sets.append("updated_at=now()")
        await con.execute(
            "UPDATE sales_orders SET %s WHERE org_id=$1 AND so_number=$2 AND line_number=$3" % ",".join(sets), *args)
        if changed:
            await _log_activity(con, user["org_id"], who, "order.edited",
                                "%s L%s · %s" % (so_number, line_number, "; ".join(changed)))
    return {"changed": True}


class ShipmentIn(BaseModel):
    qty: float = Field(gt=0)
    ship_date: str  # YYYY-MM-DD


@app.post("/api/sales_orders/{so_number}/{line_number}/ship")
async def record_shipment(so_number: str, line_number: int, body: ShipmentIn,
                          user: dict = Depends(current_user)):
    """Record a (partial) shipment: recognizes revenue proportionally on the ship date,
    increments qty_shipped, and auto-closes the line once fully shipped."""
    who = user.get("full_name") or user["email"]
    sd = _parse_date(body.ship_date)
    if sd is None:
        raise HTTPException(400, "ship_date required (YYYY-MM-DD)")
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "SELECT quantity, qty_shipped, value, status FROM sales_orders "
            "WHERE org_id=$1 AND so_number=$2 AND line_number=$3", user["org_id"], so_number, line_number)
        if not row:
            raise HTTPException(404, "Order line not found")
        ordered = float(row["quantity"] or 0)
        shipped = float(row["qty_shipped"] or 0)
        remaining = ordered - shipped
        if body.qty > remaining + 1e-9:
            raise HTTPException(400, "Cannot ship %g; only %g remaining of %g" % (body.qty, remaining, ordered))
        line_value = float(row["value"] or 0)
        recognized = round(line_value * (body.qty / ordered), 2) if ordered > 0 else 0.0
        new_shipped = shipped + body.qty
        fully = new_shipped >= ordered - 1e-9
        await con.execute(
            "INSERT INTO so_shipments (org_id, so_number, line_number, qty, ship_date, value_recognized, created_by) "
            "VALUES ($1,$2,$3,$4,$5,$6,$7)",
            user["org_id"], so_number, line_number, body.qty, sd, recognized, who)
        if fully:
            await con.execute(
                "UPDATE sales_orders SET qty_shipped=$4, ship_date=$5, status='closed', "
                "status_changed_by=$6, status_changed_at=now(), updated_at=now() "
                "WHERE org_id=$1 AND so_number=$2 AND line_number=$3",
                user["org_id"], so_number, line_number, new_shipped, sd, who)
        else:
            await con.execute(
                "UPDATE sales_orders SET qty_shipped=$4, ship_date=$5, updated_at=now() "
                "WHERE org_id=$1 AND so_number=$2 AND line_number=$3",
                user["org_id"], so_number, line_number, new_shipped, sd)
        await _log_activity(con, user["org_id"], who, "order.shipped",
                            "%s L%s · %g of %g shipped %s · $%s recognized%s"
                            % (so_number, line_number, body.qty, ordered, sd, recognized,
                               " · auto-closed" if fully else ""))
    return {"qty_shipped": new_shipped, "remaining": max(0.0, ordered - new_shipped),
            "recognized": recognized, "closed": fully}


@app.get("/api/revenue/recognized")
async def revenue_recognized(period: str = "month", user: dict = Depends(current_user)):
    trunc = {"week": "week", "month": "month", "quarter": "quarter"}.get(period, "month")
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT date_trunc($2, ship_date)::date AS bucket, sum(value_recognized) AS recognized, "
            "sum(qty) AS qty, count(*) AS shipments FROM so_shipments WHERE org_id=$1 "
            "GROUP BY 1 ORDER BY 1", user["org_id"], trunc)
        total = await con.fetchval("SELECT coalesce(sum(value_recognized),0) FROM so_shipments WHERE org_id=$1", user["org_id"])
    return {
        "period": trunc, "total": float(total or 0),
        "buckets": [{"bucket": r["bucket"].isoformat(), "recognized": float(r["recognized"] or 0),
                     "qty": float(r["qty"] or 0), "shipments": r["shipments"]} for r in rows],
    }


@app.get("/api/part_detail")
async def get_part_detail(part: str, user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        prow = await con.fetchrow(
            "SELECT part_number, description, unit_cost, uom, commodity, revision, lifecycle, classification "
            "FROM parts WHERE org_id = $1 AND part_number = $2", user["org_id"], part)
        bom = await con.fetch(
            "SELECT b.child_part_number, b.quantity, b.find_number, b.ref_designators, "
            "p.description AS child_description "
            "FROM boms b LEFT JOIN parts p ON p.org_id = b.org_id AND p.part_number = b.child_part_number "
            "WHERE b.org_id = $1 AND b.parent_part_number = $2 "
            "ORDER BY NULLIF(b.find_number,'')::int NULLS LAST, b.child_part_number", user["org_id"], part)
        vendors = await con.fetch(
            "SELECT vp.vendor_part_number, vp.unit_cost, vp.lead_time_days, vp.vendor AS vendor_code, "
            "v.name AS vendor_name "
            "FROM vendor_parts vp LEFT JOIN vendors v ON v.org_id = vp.org_id AND v.vendor_code = vp.vendor "
            "WHERE vp.org_id = $1 AND vp.part_number = $2 ORDER BY v.name NULLS LAST, vp.vendor_part_number",
            user["org_id"], part)
    part_obj = None
    if prow:
        part_obj = {
            "part_number": prow["part_number"], "description": prow["description"] or "",
            "unit_cost": float(prow["unit_cost"]) if prow["unit_cost"] is not None else None,
            "uom": prow["uom"] or "", "commodity": prow["commodity"] or "",
            "revision": prow["revision"] or "", "lifecycle": prow["lifecycle"] or "",
            "classification": prow["classification"] or "",
        }
    else:
        part_obj = {"part_number": part, "description": "", "unit_cost": None, "uom": "",
                    "commodity": "", "revision": "", "lifecycle": "", "classification": ""}
    return {
        "part": part_obj,
        "bom": [{"child_part_number": r["child_part_number"], "child_description": r["child_description"] or "",
                 "quantity": float(r["quantity"]) if r["quantity"] is not None else None,
                 "find_number": r["find_number"] or "", "ref_designators": r["ref_designators"] or ""} for r in bom],
        "vendors": [{"vendor_part_number": r["vendor_part_number"], "vendor_code": r["vendor_code"] or "",
                     "vendor_name": r["vendor_name"] or "",
                     "unit_cost": float(r["unit_cost"]) if r["unit_cost"] is not None else None,
                     "lead_time_days": r["lead_time_days"]} for r in vendors],
    }


# --------------------------------------------------------------------------- #
# data sources + document store (S3 or local) + compliance / traceability
# --------------------------------------------------------------------------- #
_DOC_TYPES = {"cert", "coc", "coa", "sop", "inspection", "dhr", "other"}


def _extract_text(filename: str, data: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith((".txt", ".md", ".csv", ".json")):
        try:
            return data.decode("utf-8", "ignore")
        except Exception:
            return ""
    if name.endswith(".pdf"):
        try:
            import io as _io
            from pypdf import PdfReader
            r = PdfReader(_io.BytesIO(data))
            return "\n".join((p.extract_text() or "") for p in r.pages)
        except Exception:
            return ""
    return ""


class DataSourceIn(BaseModel):
    kind: str
    name: str
    config: dict = {}


@app.get("/api/data_sources")
async def list_data_sources(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT id, kind, name, config, status, last_sync, last_result, created_at "
            "FROM data_sources WHERE org_id = $1 ORDER BY created_at DESC", user["org_id"])
    return [{"id": str(r["id"]), "kind": r["kind"], "name": r["name"], "config": r["config"],
             "status": r["status"], "last_sync": r["last_sync"].isoformat() if r["last_sync"] else None,
             "last_result": r["last_result"] or "",
             "created_at": r["created_at"].isoformat()} for r in rows]


@app.post("/api/data_sources")
async def create_data_source(body: DataSourceIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "INSERT INTO data_sources (org_id, kind, name, config, created_by) "
            "VALUES ($1,$2,$3,$4,$5) RETURNING id", user["org_id"], body.kind, body.name,
            json.dumps(body.config or {}), user["full_name"] or user["email"])
    return {"id": str(row["id"])}


@app.post("/api/data_sources/{source_id}/sync")
async def sync_data_source(source_id: str, user: dict = Depends(current_user)):
    """For an S3 source, list objects under its prefix and register any not-yet-indexed
    files as documents (metadata only; text extraction happens for text/PDF)."""
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    async with db.pool().acquire() as con:
        src = await con.fetchrow("SELECT id, kind, name, config FROM data_sources WHERE id=$1 AND org_id=$2",
                                 source_id, user["org_id"])
        if not src:
            raise HTTPException(404, "Data source not found")
        if src["kind"] != "s3" or not settings.s3_enabled:
            await con.execute("UPDATE data_sources SET last_sync=now(), status='connected', last_result=$2 WHERE id=$1",
                              src["id"], "Sync is only available for S3 sources on an S3-configured server")
            return {"indexed": 0, "note": "S3 not configured on server; use Upload instead"}
        cfg = src["config"] or {}
        prefix = cfg.get("prefix", "org_%s/" % user["org_id"])
        indexed = 0
        for obj in storage.list_objects(prefix):
            key = obj["key"]
            exists = await con.fetchval("SELECT 1 FROM documents WHERE org_id=$1 AND storage_key=$2", user["org_id"], key)
            if exists:
                continue
            data = storage.get_object(key)
            fn = key.split("/")[-1]
            text = _extract_text(fn, data) if data else ""
            await con.execute(
                "INSERT INTO documents (org_id, company_ref, doc_type, title, filename, storage_key, storage, "
                "source_id, content_text, size_bytes, uploaded_by) "
                "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
                user["org_id"], cfg.get("company_ref", ""), cfg.get("doc_type", "cert"), fn, fn, key,
                storage.backend_name(), src["id"], text, obj.get("size", 0), "s3-sync")
            indexed += 1
        await con.execute("UPDATE data_sources SET last_sync=now(), status='connected', last_result=$2 WHERE id=$1",
                          src["id"], "Indexed %d new document(s)" % indexed)
    return {"indexed": indexed}


@app.post("/api/documents/upload")
async def upload_document(
    file: UploadFile = File(...),
    doc_type: str = Form("cert"),
    company_ref: str = Form(""),
    lot_number: str = Form(""),
    part_number: str = Form(""),
    vendor_code: str = Form(""),
    title: str = Form(""),
    user: dict = Depends(current_user),
):
    if doc_type not in _DOC_TYPES:
        doc_type = "other"
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(413, "File too large (max 25 MB)")
    safe = "".join(c for c in (file.filename or "upload") if c.isalnum() or c in "._- ").strip().replace(" ", "_")
    key = "org_%s/%s/%s" % (user["org_id"], doc_type, safe)
    locator = storage.put_object(key, data, file.content_type or "application/octet-stream")
    text = _extract_text(file.filename or safe, data)
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "INSERT INTO documents (org_id, company_ref, doc_type, title, filename, storage_key, storage, "
            "lot_number, part_number, vendor_code, content_text, size_bytes, uploaded_by) "
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
            user["org_id"], company_ref, doc_type, title or (file.filename or safe), file.filename or safe,
            key, storage.backend_name(), lot_number, part_number, vendor_code, text, len(data),
            user["full_name"] or user["email"])
    return {"id": str(row["id"]), "storage": storage.backend_name(), "locator": locator, "indexed_text": bool(text)}


@app.get("/api/documents")
async def list_documents(lot_number: str = "", part_number: str = "", doc_type: str = "",
                         user: dict = Depends(current_user)):
    q = "SELECT id, company_ref, doc_type, title, filename, storage, lot_number, part_number, vendor_code, " \
        "size_bytes, uploaded_by, uploaded_at FROM documents WHERE org_id = $1"
    args = [user["org_id"]]
    if lot_number:
        args.append(lot_number); q += " AND lot_number = $%d" % len(args)
    if part_number:
        args.append(part_number); q += " AND part_number = $%d" % len(args)
    if doc_type:
        args.append(doc_type); q += " AND doc_type = $%d" % len(args)
    q += " ORDER BY uploaded_at DESC"
    async with db.pool().acquire() as con:
        rows = await con.fetch(q, *args)
    return [{"id": str(r["id"]), "company_ref": r["company_ref"], "doc_type": r["doc_type"],
             "title": r["title"], "filename": r["filename"], "storage": r["storage"],
             "lot_number": r["lot_number"], "part_number": r["part_number"], "vendor_code": r["vendor_code"],
             "size_bytes": r["size_bytes"], "uploaded_by": r["uploaded_by"],
             "uploaded_at": r["uploaded_at"].isoformat()} for r in rows]


@app.get("/api/documents/search")
async def search_documents(q: str, user: dict = Depends(current_user)):
    if not q.strip():
        return {"results": []}
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT id, title, filename, doc_type, company_ref, lot_number, part_number, "
            "ts_headline('english', content_text, plainto_tsquery('english',$2), "
            "'MaxFragments=2,MinWords=5,MaxWords=18') AS snippet, "
            "ts_rank(content_tsv, plainto_tsquery('english',$2)) AS rank "
            "FROM documents WHERE org_id=$1 AND content_tsv @@ plainto_tsquery('english',$2) "
            "ORDER BY rank DESC LIMIT 12", user["org_id"], q)
    return {"results": [{"id": str(r["id"]), "title": r["title"], "filename": r["filename"],
                         "doc_type": r["doc_type"], "company_ref": r["company_ref"],
                         "lot_number": r["lot_number"], "part_number": r["part_number"],
                         "snippet": r["snippet"]} for r in rows]}


@app.get("/api/documents/{doc_id}/download")
async def download_document(doc_id: str, user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        row = await con.fetchrow("SELECT filename, storage_key FROM documents WHERE id=$1 AND org_id=$2",
                                 doc_id, user["org_id"])
    if not row:
        raise HTTPException(404, "Document not found")
    data = storage.get_object(row["storage_key"])
    if data is None:
        raise HTTPException(404, "File not found in storage")
    import io as _io
    return StreamingResponse(_io.BytesIO(data), media_type="application/octet-stream",
                             headers={"Content-Disposition": 'attachment; filename="%s"' % row["filename"]})


@app.post("/api/documents/load_samples")
async def load_sample_documents(user: dict = Depends(current_user)):
    """Seed a handful of sample supplier certs/SOPs for the demo (idempotent by filename)."""
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    sample_dir = Path(__file__).resolve().parent / "sample_certs"
    loaded = 0
    if not sample_dir.exists():
        return {"loaded": 0, "note": "no sample certs bundled"}
    async with db.pool().acquire() as con:
        for f in sorted(sample_dir.glob("*")):
            if not f.is_file():
                continue
            meta = {"doc_type": "cert", "company_ref": "NextPhase", "lot": "", "part": "", "vendor": ""}
            # filename convention: <doctype>__<company>__<lot>__<part>__<name>
            parts = f.stem.split("__")
            if len(parts) >= 2:
                meta["doc_type"] = parts[0] if parts[0] in _DOC_TYPES else "cert"
                meta["company_ref"] = parts[1]
            if len(parts) >= 3:
                meta["lot"] = parts[2]
            if len(parts) >= 4:
                meta["part"] = parts[3]
            data = f.read_bytes()
            key = "org_%s/%s/%s" % (user["org_id"], meta["doc_type"], f.name)
            exists = await con.fetchval("SELECT 1 FROM documents WHERE org_id=$1 AND storage_key=$2",
                                        user["org_id"], key)
            if exists:
                continue
            storage.put_object(key, data, "text/plain")
            text = _extract_text(f.name, data)
            await con.execute(
                "INSERT INTO documents (org_id, company_ref, doc_type, title, filename, storage_key, storage, "
                "lot_number, part_number, content_text, size_bytes, uploaded_by) "
                "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
                user["org_id"], meta["company_ref"], meta["doc_type"], f.stem.replace("__", " · "), f.name,
                key, storage.backend_name(), meta["lot"], meta["part"], text, len(data), "sample-loader")
            loaded += 1
    return {"loaded": loaded, "storage": storage.backend_name()}


@app.get("/api/lots")
async def list_lots(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT lot_number, part_number, work_order, quantity, site, company_ref, mfg_date, status, disposition "
            "FROM lots WHERE org_id=$1 ORDER BY mfg_date DESC NULLS LAST, lot_number", user["org_id"])
    return [{"lot_number": r["lot_number"], "part_number": r["part_number"] or "", "work_order": r["work_order"] or "",
             "quantity": float(r["quantity"]) if r["quantity"] is not None else None, "site": r["site"] or "",
             "company_ref": r["company_ref"] or "", "mfg_date": r["mfg_date"].isoformat() if r["mfg_date"] else None,
             "status": r["status"] or "", "disposition": r["disposition"] or ""} for r in rows]


@app.get("/api/trace/lot/{lot_number}")
async def trace_lot(lot_number: str, user: dict = Depends(current_user)):
    """Assemble a Device-History-Record style trace map for a lot: the lot, its part and
    BOM components, work order, inspections, NCRs/CAPA, and linked supplier certs/docs."""
    org = user["org_id"]
    async with db.pool().acquire() as con:
        lot = await con.fetchrow(
            "SELECT lot_number, part_number, work_order, quantity, site, company_ref, mfg_date, status, disposition "
            "FROM lots WHERE org_id=$1 AND lot_number=$2", org, lot_number)
        insp = await con.fetch(
            "SELECT inspection_type, result, inspector, inspected_at, ncr_number, notes "
            "FROM inspections WHERE org_id=$1 AND lot_number=$2 ORDER BY inspected_at NULLS LAST", org, lot_number)
        ncrs = await con.fetch(
            "SELECT ncr_number, part_number, description, disposition, capa_number, status, opened_at, closed_at "
            "FROM ncrs WHERE org_id=$1 AND lot_number=$2 ORDER BY opened_at NULLS LAST", org, lot_number)
        part_number = lot["part_number"] if lot else ""
        bom = []
        if part_number:
            bom = await con.fetch(
                "SELECT b.child_part_number, b.quantity, b.find_number, b.ref_designators, p.description AS child_description "
                "FROM boms b LEFT JOIN parts p ON p.org_id=b.org_id AND p.part_number=b.child_part_number "
                "WHERE b.org_id=$1 AND b.parent_part_number=$2 ORDER BY b.child_part_number", org, part_number)
        docs = await con.fetch(
            "SELECT id, title, filename, doc_type, company_ref, vendor_code, part_number "
            "FROM documents WHERE org_id=$1 AND (lot_number=$2 OR (part_number<>'' AND part_number=$3)) "
            "ORDER BY doc_type, uploaded_at DESC", org, lot_number, part_number)
    if not lot and not insp and not ncrs and not docs:
        raise HTTPException(404, "No trace data found for lot %s" % lot_number)
    return {
        "lot": ({"lot_number": lot["lot_number"], "part_number": lot["part_number"] or "",
                 "work_order": lot["work_order"] or "", "quantity": float(lot["quantity"]) if lot["quantity"] is not None else None,
                 "site": lot["site"] or "", "company_ref": lot["company_ref"] or "",
                 "mfg_date": lot["mfg_date"].isoformat() if lot["mfg_date"] else None,
                 "status": lot["status"] or "", "disposition": lot["disposition"] or ""} if lot else
                {"lot_number": lot_number, "part_number": "", "status": "unknown"}),
        "bom": [{"child_part_number": r["child_part_number"], "child_description": r["child_description"] or "",
                 "quantity": float(r["quantity"]) if r["quantity"] is not None else None,
                 "find_number": r["find_number"] or "", "ref_designators": r["ref_designators"] or ""} for r in bom],
        "inspections": [{"inspection_type": r["inspection_type"] or "", "result": r["result"] or "",
                         "inspector": r["inspector"] or "", "inspected_at": r["inspected_at"].isoformat() if r["inspected_at"] else None,
                         "ncr_number": r["ncr_number"] or "", "notes": r["notes"] or ""} for r in insp],
        "ncrs": [{"ncr_number": r["ncr_number"], "part_number": r["part_number"] or "", "description": r["description"] or "",
                  "disposition": r["disposition"] or "", "capa_number": r["capa_number"] or "", "status": r["status"] or "",
                  "opened_at": r["opened_at"].isoformat() if r["opened_at"] else None,
                  "closed_at": r["closed_at"].isoformat() if r["closed_at"] else None} for r in ncrs],
        "documents": [{"id": str(r["id"]), "title": r["title"], "filename": r["filename"], "doc_type": r["doc_type"],
                       "company_ref": r["company_ref"], "vendor_code": r["vendor_code"], "part_number": r["part_number"]} for r in docs],
    }


@app.post("/api/ai/trace/{lot_number}")
async def ai_trace_lot(lot_number: str, user: dict = Depends(current_user)):
    """Compile a cited audit narrative for a lot using the trace map + document snippets."""
    trace = await trace_lot(lot_number, user)  # reuse assembly (raises 404 if empty)
    async with db.pool().acquire() as con:
        docs = await con.fetch(
            "SELECT title, filename, doc_type, left(content_text, 800) AS excerpt "
            "FROM documents WHERE org_id=$1 AND (lot_number=$2 OR part_number=$3) LIMIT 8",
            user["org_id"], lot_number, trace["lot"].get("part_number", ""))
    doc_ctx = "\n\n".join("DOCUMENT: %s (%s)\n%s" % (d["title"] or d["filename"], d["doc_type"], d["excerpt"] or "") for d in docs)
    system = (
        "You are a quality/regulatory audit assistant for a medical-device manufacturer under FDA 21 CFR Part 820 "
        "and Part 11. Compile a concise, factual Device History Record trace summary for the given lot. "
        "Cite documents by title in [brackets] when a statement is supported by one. Note any open NCR/CAPA or hold "
        "as a compliance risk. Do not invent data not present in the trace.\n\n"
        "TRACE_MAP = " + json.dumps(trace) + ("\n\nDOCUMENTS:\n" + doc_ctx if doc_ctx else ""))
    text = await ai_complete(system, [{"role": "user", "content": "Compile the compliance trace map for lot %s." % lot_number}])
    return {"lot_number": lot_number, "narrative": text, "trace": trace}


_SAMPLE_ORDER = ["parts", "boms", "vendors", "vendor_parts", "customers",
                 "sales_orders", "work_orders", "operators", "lots", "inspections", "ncrs", "quotes"]


def _sample_dir(industry: str):
    if industry not in ("machining", "fiber"):
        return None
    return Path(__file__).resolve().parent / "sample_data" / industry


class SampleDatasetIn(BaseModel):
    industry: str  # "machining" | "fiber"


@app.post("/api/admin/load_sample_dataset")
async def load_sample_dataset(body: SampleDatasetIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    d = _sample_dir(body.industry)
    if not d or not d.exists():
        raise HTTPException(404, "Unknown industry dataset")
    results = {}
    async with db.pool().acquire() as con:
        for entity in _SAMPLE_ORDER:
            f = d / (entity + ".csv")
            if not f.exists():
                continue
            rows, _headers = importer.parse_csv(f.read_text())
            if not rows:
                continue
            try:
                r = await importer.do_import(con, user["org_id"], entity, rows)
                results[entity] = {"inserted": r["inserted"], "updated": r["updated"], "errors": r["error_count"]}
                await con.execute(
                    "INSERT INTO import_events (org_id, entity, inserted, updated, errors, by_user) "
                    "VALUES ($1,$2,$3,$4,$5,$6)",
                    user["org_id"], entity, r["inserted"], r["updated"], r["error_count"], user["user_id"])
            except Exception as e:
                results[entity] = {"error": str(e)[:200]}
    return {"industry": body.industry, "results": results}


@app.get("/api/admin/sample_dataset/{industry}/{entity}.csv")
async def download_sample_csv(industry: str, entity: str, user: dict = Depends(current_user)):
    d = _sample_dir(industry)
    if not d:
        raise HTTPException(404, "Unknown industry")
    f = d / (entity + ".csv")
    if not f.exists():
        raise HTTPException(404, "No such sample file")
    import io as _io
    return StreamingResponse(_io.BytesIO(f.read_bytes()), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="%s_%s.csv"' % (industry, entity)})


@app.get("/api/quotes")
async def list_quotes(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT quote_number, customer, product_family, custom_attributes, quantity, value, "
            "required_date, promised_date, expected_ship_date, owner, status, blocker, blocker_category, "
            "next_action, site, company_ref, notes, converted_so "
            "FROM quotes WHERE org_id=$1 ORDER BY "
            "CASE status WHEN 'open' THEN 0 WHEN 'quoted' THEN 1 WHEN 'won' THEN 2 "
            "WHEN 'converted' THEN 3 ELSE 4 END, required_date NULLS LAST, quote_number", user["org_id"])

    def d(v):
        return v.isoformat() if v else None
    return [{
        "quote_number": r["quote_number"], "customer": r["customer"] or "",
        "product_family": r["product_family"] or "", "custom_attributes": r["custom_attributes"] or "",
        "quantity": float(r["quantity"]) if r["quantity"] is not None else None,
        "value": float(r["value"]) if r["value"] is not None else None,
        "required_date": d(r["required_date"]), "promised_date": d(r["promised_date"]),
        "expected_ship_date": d(r["expected_ship_date"]), "owner": r["owner"] or "",
        "status": r["status"] or "open", "blocker": r["blocker"] or "",
        "blocker_category": r["blocker_category"] or "", "next_action": r["next_action"] or "",
        "site": r["site"] or "", "company_ref": r["company_ref"] or "", "notes": r["notes"] or "",
        "converted_so": r["converted_so"] or "",
    } for r in rows]


@app.post("/api/quotes/{quote_number}/convert")
async def convert_quote(quote_number: str, user: dict = Depends(current_user)):
    """Turn a quote into a sales order (single line, line 10). The product family becomes
    the order's end item so it shows on the delivery board. Idempotent per quote."""
    org = user["org_id"]
    async with db.pool().acquire() as con:
        q = await con.fetchrow(
            "SELECT quote_number, customer, product_family, quantity, value, required_date, promised_date, "
            "site, status, converted_so FROM quotes WHERE org_id=$1 AND quote_number=$2", org, quote_number)
        if not q:
            raise HTTPException(404, "Quote not found")
        if q["converted_so"]:
            return {"so_number": q["converted_so"], "already": True}
        base = "".join(c for c in quote_number if c.isalnum() or c in "-_") or "Q"
        so_number = "SO-" + base
        # avoid collision with an existing SO number
        exists = await con.fetchval("SELECT 1 FROM sales_orders WHERE org_id=$1 AND so_number=$2", org, so_number)
        if exists:
            so_number = so_number + "-C"
        promise = q["promised_date"] or q["required_date"]
        await con.execute(
            "INSERT INTO sales_orders (org_id, so_number, line_number, customer, site, promise_date, "
            "part_number, quantity, value, status) VALUES ($1,$2,10,$3,$4,$5,$6,$7,$8,'open') "
            "ON CONFLICT (org_id, so_number, line_number) DO NOTHING",
            org, so_number, q["customer"] or "", q["site"] or "", promise,
            q["product_family"] or "", q["quantity"], q["value"])
        await con.execute(
            "UPDATE quotes SET status='converted', converted_so=$3, updated_at=now() "
            "WHERE org_id=$1 AND quote_number=$2", org, quote_number, so_number)
    return {"so_number": so_number, "already": False}


@app.get("/api/work_orders")
async def get_work_orders(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT wo_number, part_number, description, site, status FROM work_orders "
            "WHERE org_id = $1 ORDER BY wo_number", user["org_id"])
    return [{"wo_number": r["wo_number"], "part_number": r["part_number"] or "",
             "description": r["description"] or "", "site": r["site"] or "", "status": r["status"] or ""}
            for r in rows]


@app.get("/api/parts")
async def get_parts(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT part_number, description, unit_cost, commodity, revision, lifecycle, classification FROM parts "
            "WHERE org_id = $1 ORDER BY part_number", user["org_id"])
    return [dict(r) | {"unit_cost": float(r["unit_cost"]) if r["unit_cost"] is not None else None} for r in rows]


# --------------------------------------------------------------------------- #
# persistent blockers
# --------------------------------------------------------------------------- #
class BlockerIn(BaseModel):
    title: str = Field(min_length=1, max_length=400)
    sos: list = Field(default_factory=list)
    parts: list = Field(default_factory=list)
    wo: Optional[str] = None
    assignee: Optional[str] = None
    action: str = Field(default="", max_length=2000)
    status: Optional[str] = None


class BlockerPatch(BaseModel):
    status: Optional[str] = None
    assignee: Optional[str] = None
    new_promise: Optional[str] = None  # YYYY-MM-DD or "" to clear


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


def _blocker_out(r) -> dict:
    return {
        "id": r["id"], "title": r["title"], "status": r["status"], "assignee": r["assignee"],
        "review_status": (r["review_status"] if "review_status" in r else "confirmed"),
        "opened_by": r["opened_by"], "action": r["action"] or "", "wo": r["wo"],
        "sos": r["sos"] or [], "parts": r["parts"] or [], "comments": r["comments"] or [],
        "new_promise": r["new_promise"].isoformat() if r["new_promise"] else None,
        "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        "closed_at": r["closed_at"].isoformat() if r["closed_at"] else None,
        "closed_by": r["closed_by"],
    }


async def _log_activity(con, org_id, who, atype, detail):
    await con.execute(
        "INSERT INTO activity_events (org_id, type, detail, by_user) VALUES ($1,$2,$3,$4)",
        org_id, atype, detail[:300], who)


@app.get("/api/blockers")
async def list_blockers(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch("SELECT * FROM blockers WHERE org_id = $1 ORDER BY created_at", user["org_id"])
    return [_blocker_out(r) for r in rows]


@app.post("/api/blockers")
async def create_blocker(body: BlockerIn, user: dict = Depends(current_user)):
    who = user.get("full_name") or user["email"]
    status = "assigned" if body.assignee else (body.status or "open")
    if status not in ("open", "assigned", "closed"):
        status = "open"
    async with db.pool().acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM blockers WHERE org_id = $1", user["org_id"])
        bid = "BLK-" + str(2001 + int(n))
        row = await con.fetchrow(
            "INSERT INTO blockers (id, org_id, title, status, assignee, opened_by, action, wo, sos, parts, comments) "
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'[]'::jsonb) RETURNING *",
            bid, user["org_id"], body.title, status, body.assignee, who, body.action, body.wo,
            body.sos, body.parts)
        await _log_activity(con, user["org_id"], who, "blocker.created", bid + " · " + body.title)
    return _blocker_out(row)


@app.patch("/api/blockers/{bid}")
async def patch_blocker(bid: str, body: BlockerPatch, user: dict = Depends(current_user)):
    who = user.get("full_name") or user["email"]
    async with db.pool().acquire() as con:
        cur = await con.fetchrow("SELECT * FROM blockers WHERE org_id = $1 AND id = $2", user["org_id"], bid)
        if not cur:
            raise HTTPException(404, "Blocker not found")
        status = cur["status"]
        assignee = cur["assignee"]
        closed_at = cur["closed_at"]
        closed_by = cur["closed_by"]
        new_promise = cur["new_promise"]
        detail_bits = []
        if body.assignee is not None:
            assignee = body.assignee or None
            if status != "closed":
                status = "assigned" if assignee else "open"
            detail_bits.append("assignee=" + (assignee or "unassigned"))
        if body.status is not None and body.status in ("open", "assigned", "closed"):
            status = body.status
            detail_bits.append("status=" + status)
        if status == "closed":
            if closed_at is None:
                closed_at = datetime.now(timezone.utc)
                closed_by = who
        else:
            closed_at = None
            closed_by = None
        if body.new_promise is not None:
            if body.new_promise == "":
                new_promise = None
            else:
                from datetime import date as _date
                new_promise = _date.fromisoformat(body.new_promise)
            detail_bits.append("revisedPromise=" + (body.new_promise or "cleared"))
        row = await con.fetchrow(
            "UPDATE blockers SET status=$3, assignee=$4, closed_at=$5, closed_by=$6, new_promise=$7 "
            "WHERE org_id=$1 AND id=$2 RETURNING *",
            user["org_id"], bid, status, assignee, closed_at, closed_by, new_promise)
        await _log_activity(con, user["org_id"], who, "blocker.update", bid + " · " + ", ".join(detail_bits))
    return _blocker_out(row)


@app.post("/api/blockers/{bid}/comments")
async def add_blocker_comment(bid: str, body: CommentIn, user: dict = Depends(current_user)):
    who = user.get("full_name") or user["email"]
    entry = {"ts": datetime.now(timezone.utc).isoformat(), "who": who, "text": body.text}
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "UPDATE blockers SET comments = comments || $3::jsonb WHERE org_id=$1 AND id=$2 RETURNING *",
            user["org_id"], bid, [entry])
        if not row:
            raise HTTPException(404, "Blocker not found")
        await _log_activity(con, user["org_id"], who, "blocker.comment", bid + ": " + body.text[:70])
    return _blocker_out(row)


# --------------------------------------------------------------------------- #
# Delivery-Risk Agent: flag past-due orders; humans confirm/dismiss
# --------------------------------------------------------------------------- #
@app.post("/api/agent/scan_delivery_risk")
async def scan_delivery_risk(user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    async with db.pool().acquire() as con:
        res = await agent.scan_org(con, user["org_id"])
    return res


@app.post("/api/blockers/{bid}/confirm")
async def confirm_blocker(bid: str, user: dict = Depends(current_user)):
    """Human confirms an agent-flagged blocker — it becomes a real (red) blocker."""
    who = user.get("full_name") or user["email"]
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "UPDATE blockers SET review_status='confirmed' WHERE org_id=$1 AND id=$2 RETURNING *",
            user["org_id"], bid)
        if not row:
            raise HTTPException(404, "Blocker not found")
        await _log_activity(con, user["org_id"], who, "blocker.confirmed", bid + " confirmed from agent review")
    return _blocker_out(row)


@app.post("/api/blockers/{bid}/dismiss")
async def dismiss_blocker(bid: str, user: dict = Depends(current_user)):
    """Human dismisses an agent-flagged blocker as a false alarm — closes it."""
    who = user.get("full_name") or user["email"]
    entry = {"ts": datetime.now(timezone.utc).isoformat(), "who": who, "text": "Dismissed agent finding (not a blocker)."}
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "UPDATE blockers SET status='closed', review_status='confirmed', closed_at=now(), "
            "closed_by=$3, comments = comments || $4::jsonb WHERE org_id=$1 AND id=$2 RETURNING *",
            user["org_id"], bid, who, [entry])
        if not row:
            raise HTTPException(404, "Blocker not found")
        await _log_activity(con, user["org_id"], who, "blocker.dismissed", bid + " dismissed (agent false alarm)")
    return _blocker_out(row)


# --------------------------------------------------------------------------- #
# connector catalog + test
# --------------------------------------------------------------------------- #
@app.get("/api/connectors/catalog")
async def connector_catalog(user: dict = Depends(current_user)):
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT type, label, category, enabled, auth_method, fields, doc_url "
            "FROM connector_catalog ORDER BY sort, label")
    return [dict(r) for r in rows]


@app.post("/api/connectors/{ctype}/test")
async def test_connector(ctype: str, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only an org admin can test connectors")
    async with db.pool().acquire() as con:
        row = await con.fetchrow(
            "SELECT config, secret_ciphertext FROM connector_credentials WHERE org_id = $1 AND type = $2",
            user["org_id"], ctype)
    if not row or not row["secret_ciphertext"]:
        raise HTTPException(400, "Save the connector configuration first")
    secret = decrypt_bytes(row["secret_ciphertext"])
    cfg = row["config"] or {}
    ok, message = await connectors_rest.test_connection(ctype, cfg.get("base_url", ""), secret, cfg)
    return {"ok": ok, "message": message}


# --------------------------------------------------------------------------- #
# invites
# --------------------------------------------------------------------------- #
class InviteIn(BaseModel):
    email: EmailStr


class AcceptIn(BaseModel):
    token: str
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=10, max_length=200)
    accept_terms: bool = False


@app.post("/api/invites")
async def create_invite(body: InviteIn, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only an org admin can invite people")
    token = secrets.token_urlsafe(24)
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    async with db.pool().acquire() as con:
        if await con.fetchval("SELECT 1 FROM users WHERE lower(email) = lower($1)", body.email):
            raise HTTPException(409, "That email already has an account")
        async with con.transaction():
            await ensure_seat(con, user["org_id"])
        await con.execute(
            "INSERT INTO invites (org_id, email, token, invited_by, role, expires_at) "
            "VALUES ($1, $2, $3, $4, 'member', $5)",
            user["org_id"], body.email, token, user["user_id"], expires)
    accept_url = settings.app_base_url.rstrip("/") + "/invite?token=" + token
    org_name = user.get("legal_name") or "Your organization"
    inviter = user.get("full_name") or user.get("email") or "An admin"
    sent = emailer.send_invite_email(body.email, org_name, inviter, accept_url)
    return {"ok": True, "invite_url": accept_url, "emailed": sent}


@app.get("/api/invites")
async def list_invites(user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    async with db.pool().acquire() as con:
        rows = await con.fetch(
            "SELECT id, email, status, created_at, expires_at FROM invites "
            "WHERE org_id = $1 AND portal_customer IS NULL ORDER BY created_at DESC", user["org_id"])
    return [{"id": str(r["id"]), "email": r["email"], "status": r["status"],
             "created_at": r["created_at"].isoformat(), "expires_at": r["expires_at"].isoformat()} for r in rows]


@app.delete("/api/invites/{invite_id}")
async def revoke_invite(invite_id: str, user: dict = Depends(current_user)):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Admins only")
    try:
        iid = uuid.UUID(invite_id)
    except ValueError:
        raise HTTPException(400, "Bad invite id")
    async with db.pool().acquire() as con:
        await con.execute(
            "UPDATE invites SET status='revoked' WHERE id=$1 AND org_id=$2 AND status='pending'",
            iid, user["org_id"])
    return {"ok": True}


@app.get("/api/invites/lookup")
async def lookup_invite(token: str):
    async with db.pool().acquire() as con:
        r = await con.fetchrow(
            "SELECT i.email, i.status, i.expires_at, i.portal_customer_name, o.legal_name FROM invites i "
            "JOIN organizations o ON o.id = i.org_id WHERE i.token = $1", token)
    if not r:
        raise HTTPException(404, "Invite not found")
    if r["status"] != "pending":
        raise HTTPException(410, "This invite is no longer valid")
    if r["expires_at"] < datetime.now(timezone.utc):
        raise HTTPException(410, "This invite has expired")
    return {"email": r["email"], "org": {"legal_name": r["legal_name"]},
            "portal_for": r["portal_customer_name"]}


@app.post("/api/invites/accept")
async def accept_invite(body: AcceptIn, resp: Response):
    if not body.accept_terms:
        raise HTTPException(400, "Please accept the Terms of Service to continue.")
    secret = mfa.new_secret()
    async with db.pool().acquire() as con:
        async with con.transaction():
            inv = await con.fetchrow(
                "SELECT id, org_id, email, status, expires_at, portal_customer, portal_customer_name "
                "FROM invites WHERE token = $1 FOR UPDATE",
                body.token)
            if not inv or inv["status"] != "pending":
                raise HTTPException(410, "This invite is no longer valid")
            if inv["expires_at"] < datetime.now(timezone.utc):
                raise HTTPException(410, "This invite has expired")
            if await con.fetchval("SELECT 1 FROM users WHERE lower(email) = lower($1)", inv["email"]):
                raise HTTPException(409, "That email already has an account")
            portal = inv["portal_customer"]
            if not portal:
                await ensure_seat(con, inv["org_id"])  # portal people never take a seat
            full = (body.first_name.strip() + " " + body.last_name.strip()).strip()
            user_id = await con.fetchval(
                "INSERT INTO users (org_id, email, full_name, password_hash, role, mfa_secret, mfa_enabled, "
                "portal_customer, portal_customer_name, terms_accepted_at, terms_version) "
                "VALUES ($1, $2, $3, $4, 'member', $5, false, $6, $7, now(), $8) RETURNING id",
                inv["org_id"], inv["email"], full, hash_password(body.password), encrypt_str(secret),
                portal, inv["portal_customer_name"] if portal else None, settings.terms_version)
            await con.execute("UPDATE invites SET status='accepted', accepted_at=now() WHERE id=$1", inv["id"])
            sid = await create_session(con, user_id, mfa_passed=False)
    set_session_cookie(resp, sid)
    uri = mfa.provisioning_uri(secret, inv["email"])
    return {"mfa_setup": {"otpauth_uri": uri, "qr_svg": mfa.qr_svg(uri), "secret": secret}, "email": inv["email"],
            "next": settings.doc_base_url if portal else None}

# --------------------------------------------------------------------------- #
# Customer portal
#
# A Threadwire customer's admins invite people from that company's own
# customers. Each portal person belongs to exactly one customer record in the
# company's Docs vault, signs in only to Threadwire Docs, sees only what is
# shared with that customer, must use two-step sign-in, and never counts
# toward the company's plan.
# --------------------------------------------------------------------------- #
class PortalInviteIn(BaseModel):
    email: EmailStr
    customer_id: str = Field(min_length=1, max_length=80)


class ActiveIn(BaseModel):
    active: bool


def require_org_admin(user: dict):
    if user["role"] not in ("org_admin", "superadmin"):
        raise HTTPException(403, "Only your company's Threadwire admins can manage the customer portal")


async def portal_customer_record(con, org_id, customer_id: str) -> str:
    """The name of a live customer record in this company's Docs vault, so an
    invite can only ever point at one of the company's own customers."""
    name = await con.fetchval(
        "SELECT title FROM doc_objects WHERE org_id=$1 AND id=$2 AND object_type_id='customer' "
        "AND NOT deleted AND NOT is_template", org_id, customer_id)
    if not name:
        raise HTTPException(404, "That customer isn't in your Docs vault")
    return name


@app.post("/api/portal/invites")
async def portal_invite(body: PortalInviteIn, user: dict = Depends(current_user)):
    require_org_admin(user)
    token = secrets.token_urlsafe(24)
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    async with db.pool().acquire() as con:
        if await con.fetchval("SELECT 1 FROM users WHERE lower(email) = lower($1)", body.email):
            raise HTTPException(409, "That email already has a Threadwire account")
        customer_name = await portal_customer_record(con, user["org_id"], body.customer_id)
        async with con.transaction():
            # One live invite per email: a new one replaces any older one.
            await con.execute(
                "UPDATE invites SET status='revoked' WHERE org_id=$1 AND lower(email)=lower($2) AND status='pending'",
                user["org_id"], body.email)
            await con.execute(
                "INSERT INTO invites (org_id, email, token, invited_by, role, expires_at, portal_customer, portal_customer_name) "
                "VALUES ($1, $2, $3, $4, 'member', $5, $6, $7)",
                user["org_id"], body.email, token, user["user_id"], expires, body.customer_id, customer_name)
    accept_url = settings.app_base_url.rstrip("/") + "/invite?token=" + token
    org_name = user.get("legal_name") or "Your supplier"
    inviter = user.get("full_name") or user.get("email") or "An admin"
    sent = emailer.send_portal_invite_email(body.email, org_name, inviter, customer_name, accept_url)
    return {"ok": True, "invite_url": accept_url, "emailed": sent}


@app.get("/api/portal/people")
async def portal_people(user: dict = Depends(current_user)):
    require_org_admin(user)
    async with db.pool().acquire() as con:
        people = await con.fetch(
            "SELECT id, email, full_name, is_active, mfa_enabled, portal_customer, portal_customer_name, "
            "terms_accepted_at, created_at FROM users WHERE org_id=$1 AND portal_customer IS NOT NULL "
            "ORDER BY portal_customer_name, email", user["org_id"])
        invites = await con.fetch(
            "SELECT id, email, portal_customer, portal_customer_name, created_at, expires_at FROM invites "
            "WHERE org_id=$1 AND portal_customer IS NOT NULL AND status='pending' AND expires_at > now() "
            "ORDER BY created_at DESC", user["org_id"])
    return {
        "people": [{
            "id": str(r["id"]), "email": r["email"], "full_name": r["full_name"], "active": bool(r["is_active"]),
            "two_step": bool(r["mfa_enabled"]), "customer_id": r["portal_customer"],
            "customer_name": r["portal_customer_name"],
            "terms_accepted_at": r["terms_accepted_at"].isoformat() if r["terms_accepted_at"] else None,
        } for r in people],
        "invites": [{
            "id": str(r["id"]), "email": r["email"], "customer_id": r["portal_customer"],
            "customer_name": r["portal_customer_name"], "expires_at": r["expires_at"].isoformat(),
        } for r in invites],
    }


async def _portal_person(con, org_id, person_id: str):
    try:
        pid = uuid.UUID(person_id)
    except ValueError:
        raise HTTPException(400, "Bad id")
    row = await con.fetchrow(
        "SELECT id FROM users WHERE id=$1 AND org_id=$2 AND portal_customer IS NOT NULL", pid, org_id)
    if not row:
        raise HTTPException(404, "That person isn't in your customer portal")
    return pid


@app.post("/api/portal/people/{person_id}/active")
async def portal_set_active(person_id: str, body: ActiveIn, user: dict = Depends(current_user)):
    """Turn a customer's login off or back on. Turning it off signs them out
    everywhere at once."""
    require_org_admin(user)
    async with db.pool().acquire() as con:
        async with con.transaction():
            pid = await _portal_person(con, user["org_id"], person_id)
            await con.execute("UPDATE users SET is_active=$1 WHERE id=$2", body.active, pid)
            if not body.active:
                await con.execute("DELETE FROM sessions WHERE user_id=$1", pid)
    return {"ok": True}


@app.delete("/api/portal/invites/{invite_id}")
async def portal_revoke_invite(invite_id: str, user: dict = Depends(current_user)):
    require_org_admin(user)
    try:
        iid = uuid.UUID(invite_id)
    except ValueError:
        raise HTTPException(400, "Bad invite id")
    async with db.pool().acquire() as con:
        await con.execute(
            "UPDATE invites SET status='revoked' WHERE id=$1 AND org_id=$2 AND status='pending' "
            "AND portal_customer IS NOT NULL", iid, user["org_id"])
    return {"ok": True}


@app.post("/api/admin/members/{member_id}/reset-two-step")
async def reset_two_step(member_id: str, user: dict = Depends(current_user)):
    """For someone who lost their phone: clears their two-step setup and signs
    them out. Their next sign-in, with their password, asks them to set it up
    again. Works for staff and customer portal people in the same company."""
    require_org_admin(user)
    try:
        mid = uuid.UUID(member_id)
    except ValueError:
        raise HTTPException(400, "Bad id")
    if str(mid) == str(user["user_id"]):
        raise HTTPException(400, "You can't reset your own two-step sign-in. Ask another admin.")
    async with db.pool().acquire() as con:
        async with con.transaction():
            ok = await con.fetchval("SELECT 1 FROM users WHERE id=$1 AND org_id=$2", mid, user["org_id"])
            if not ok:
                raise HTTPException(404, "Person not found")
            await con.execute(
                "UPDATE users SET mfa_enabled=false, mfa_secret=$1 WHERE id=$2", encrypt_str(mfa.new_secret()), mid)
            await con.execute("DELETE FROM sessions WHERE user_id=$1", mid)
    return {"ok": True}
