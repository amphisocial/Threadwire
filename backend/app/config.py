from __future__ import annotations

import base64
import os


class Settings:
    database_url = os.environ.get(
        "DATABASE_URL", "postgresql://threadwire:threadwire@localhost:5432/threadwire")
    secret_key_b64 = os.environ.get("TW_SECRET_KEY", "")
    anthropic_api_key = os.environ.get("ANTHROPIC_API_KEY", "")
    anthropic_model = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-4-6")
    anthropic_max_tokens = int(os.environ.get("ANTHROPIC_MAX_TOKENS", "1024"))

    # AI_MODEL is the documented setting. Accept older aliases as well so
    # existing deployments do not silently fall back to Anthropic.
    ai_provider = (
        os.environ.get("AI_MODEL")
        or os.environ.get("AI_PROVIDER")
        or os.environ.get("AI_Provider")
        or "anthropic"
    ).strip().lower()
    openai_api_key = os.environ.get("OPENAI_API_KEY", "")
    openai_model = os.environ.get("OPENAI_MODEL", "gpt-4o-mini")
    gemini_api_key = os.environ.get("GEMINI_API_KEY", "")
    gemini_model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")

    payment_mode = os.environ.get("PAYMENT_MODE", "test").strip().lower()
    _payment_live = payment_mode in ("prod", "production", "live")
    stripe_secret_key = (
        (os.environ.get("STRIPE_SECRET_KEY_LIVE") if _payment_live else os.environ.get("STRIPE_SECRET_KEY_TEST"))
        or os.environ.get("STRIPE_SECRET_KEY", ""))
    stripe_price_pro = (
        (os.environ.get("STRIPE_PRICE_PRO_LIVE") if _payment_live else os.environ.get("STRIPE_PRICE_PRO_TEST"))
        or os.environ.get("STRIPE_PRICE_PRO", ""))
    stripe_price_enterprise = (
        (os.environ.get("STRIPE_PRICE_ENTERPRISE_LIVE") if _payment_live else os.environ.get("STRIPE_PRICE_ENTERPRISE_TEST"))
        or os.environ.get("STRIPE_PRICE_ENTERPRISE", ""))
    stripe_webhook_secret = (
        (os.environ.get("STRIPE_WEBHOOK_SECRET_LIVE") if _payment_live else os.environ.get("STRIPE_WEBHOOK_SECRET_TEST"))
        or os.environ.get("STRIPE_WEBHOOK_SECRET", ""))

    # ----- Product subscription pricing (per seat / month) --------------------
    # Three products x three tiers. Tier is a fixed seat block billed at the cap;
    # Stripe price IDs are per-seat, so checkout passes quantity = seat cap.
    PRODUCTS = ("delivery", "workforce", "requirements")
    TIERS = {
        "pro":      {"label": "Pro",      "seats": 10,  "rate": 3.99},
        "gold":     {"label": "Gold",     "seats": 50,  "rate": 9.99},
        "platinum": {"label": "Platinum", "seats": 100, "rate": 24.99},
    }

    # ----- Company plans (one plan per company, covers every product) ------
    # By number of active, licensed users, each with a starting storage
    # allowance. users=None means no user limit. Prices are not set yet, so
    # a plan is changed by a Threadwire platform admin, not by checkout.
    PLANS = {
        "team":       {"label": "Team",       "min_users": 1,   "users": 25,   "storage_gb": 25},
        "business":   {"label": "Business",   "min_users": 26,  "users": 100,  "storage_gb": 100},
        "scale":      {"label": "Scale",      "min_users": 101, "users": 500,  "storage_gb": 500},
        "enterprise": {"label": "Enterprise", "min_users": 501, "users": None, "storage_gb": 3072},
    }

    @classmethod
    def product_price_id(cls, product: str, tier: str) -> str:
        """Resolve the per-seat Stripe price id for a product+tier from env.
        Looks up STRIPE_PRICE_<PRODUCT>_<TIER>[_LIVE|_TEST], with a plain
        fallback, e.g. STRIPE_PRICE_WORKFORCE_GOLD_LIVE."""
        base = "STRIPE_PRICE_%s_%s" % (product.upper(), tier.upper())
        suffix = "_LIVE" if cls._payment_live else "_TEST"
        return (os.environ.get(base + suffix) or os.environ.get(base) or "").strip()

    free_daily_tokens = int(os.environ.get("FREE_DAILY_TOKENS", "5"))
    cookie_secure = os.environ.get("COOKIE_SECURE", "true").lower() == "true"
    # Share the session cookie across product subdomains (delivery/workforce/
    # requirements.threadwire.ai). Set TW_COOKIE_DOMAIN=.threadwire.ai in prod.
    # Empty string = host-only cookie (dev/localhost default).
    cookie_domain = os.environ.get("TW_COOKIE_DOMAIN", "").strip()
    session_days = int(os.environ.get("SESSION_DAYS", "14"))

    app_base_url = os.environ.get("APP_BASE_URL", "https://threadwire.ai")
    # Threadwire Docs, where customer portal people sign in.
    doc_base_url = os.environ.get("DOC_BASE_URL", "https://doc.threadwire.ai")
    # Everyone accepts these when they sign up or accept an invite. Bump the
    # version when the terms change.
    terms_url = os.environ.get("TERMS_URL", "https://threadwire.ai/terms")
    terms_version = os.environ.get("TERMS_VERSION", "2026-12-28")

    smtp_host = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.environ.get("SMTP_PORT", "587"))
    smtp_user = os.environ.get("SMTP_USER", "")
    smtp_pass = os.environ.get("SMTP_PASS", "")
    smtp_from = os.environ.get("SMTP_FROM", "")

    # Document store. If an S3 bucket is configured, documents live in S3; otherwise
    # they fall back to a local directory so the demo works without AWS.
    s3_bucket = os.environ.get("THREADWIRE_S3_BUCKET", "")
    s3_region = os.environ.get("THREADWIRE_S3_REGION", os.environ.get("AWS_REGION", "us-east-1"))
    s3_prefix = os.environ.get("THREADWIRE_S3_PREFIX", "")
    aws_access_key_id = os.environ.get("AWS_ACCESS_KEY_ID", "")
    aws_secret_access_key = os.environ.get("AWS_SECRET_ACCESS_KEY", "")
    local_upload_dir = os.environ.get("THREADWIRE_UPLOAD_DIR", "/opt/threadwire/backend/uploads")

    @property
    def s3_enabled(self) -> bool:
        return bool(self.s3_bucket)

    # Private install: Threadwire running in a customer's own cloud, started by
    # the install gateway (selfhost/gateway). The gateway checks the license and
    # passes the products it turns on; Docs is always on when the license is good.
    self_hosted = os.environ.get("TW_SELF_HOSTED", "") == "1"
    licensed_products = tuple(
        p.strip() for p in os.environ.get("TW_LICENSED_PRODUCTS", "").split(",") if p.strip())
    # Threadwire's own server only: signs license keys for private installs.
    # Base64 of the 32-byte Ed25519 private key. Never set it in an install.
    license_private_key = os.environ.get("TW_LICENSE_PRIVATE_KEY", "")
    # A private install's staff-account limit, from its license (empty = none).
    license_max_users = int(os.environ.get("TW_LICENSE_MAX_USERS") or 0) or None

    contact_recipients = os.environ.get("CONTACT_RECIPIENTS", "anu@threadwire.ai,maro@threadwire.ai")

    def secret_key(self) -> bytes:
        if not self.secret_key_b64:
            raise RuntimeError("TW_SECRET_KEY is not set")
        key = base64.b64decode(self.secret_key_b64)
        if len(key) != 32:
            raise RuntimeError("TW_SECRET_KEY must be base64 of exactly 32 bytes")
        return key


settings = Settings()
