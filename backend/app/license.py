"""Threadwire private install licenses (issuing side).

A key is ``TWL1.<payload>.<signature>``: the payload is base64url JSON and the
signature is Ed25519 over ``TWL1.<payload>``. Keys are checked inside a
customer's install by selfhost/gateway/license.cjs, which carries only the
public key. This module signs keys on Threadwire's own server, with the private
key from the ``TW_LICENSE_PRIVATE_KEY`` setting (base64 of the 32-byte key, or a
PEM file's text). The two files must stay in step.
"""
from __future__ import annotations

import base64
import datetime as dt
import json
import re
import secrets

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

PREFIX = "TWL1"
PRODUCTS = ("doc", "delivery", "workforce")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_HOST = re.compile(r"^[a-z0-9.-]+$")


def _b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64u(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def private_key_from_text(text: str) -> Ed25519PrivateKey:
    t = (text or "").strip()
    if not t:
        raise ValueError("TW_LICENSE_PRIVATE_KEY is not set on this server.")
    if "BEGIN" in t:
        key = serialization.load_pem_private_key(t.encode(), password=None)
        if not isinstance(key, Ed25519PrivateKey):
            raise ValueError("The license private key must be an Ed25519 key.")
        return key
    raw = base64.b64decode(t)
    if len(raw) != 32:
        raise ValueError("The license private key must be base64 of 32 bytes.")
    return Ed25519PrivateKey.from_private_bytes(raw)


def public_key_b64(private_text: str) -> str:
    pub = private_key_from_text(private_text).public_key()
    return base64.b64encode(pub.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode()


def _date(value, name: str) -> str:
    s = str(value or "").strip()
    if not _DATE.match(s):
        raise ValueError(f"{name} must be a date like 2027-12-31.")
    dt.date.fromisoformat(s)
    return s


def normalize(payload: dict) -> dict:
    products = [p for p in PRODUCTS if p in {str(x) for x in (payload.get("products") or [])}]
    unknown = {str(x) for x in (payload.get("products") or [])} - set(PRODUCTS)
    if unknown:
        raise ValueError("Unknown product: " + ", ".join(sorted(unknown)))
    if not products:
        raise ValueError("A license needs at least one product.")
    customer = str(payload.get("customer") or "").strip()
    if not customer:
        raise ValueError("A license needs the customer's name.")
    issued = _date(payload.get("issued") or dt.datetime.now(dt.timezone.utc).date().isoformat(), "issued")
    expires = _date(payload.get("expires"), "expires")
    if expires < issued:
        raise ValueError("expires is before the issue date.")
    users = payload.get("users")
    if users in ("", None):
        users = None
    else:
        users = int(users)
        if users < 1:
            raise ValueError("users must be a whole number above 0.")
    site = (str(payload.get("site") or "").strip().lower()) or None
    if site and not _HOST.match(site):
        raise ValueError("site must be a host name like docs.example.com.")
    return {
        "v": 1,
        "id": payload.get("id") or "lic_" + secrets.token_hex(5).upper(),
        "customer": customer,
        "products": products,
        "issued": issued,
        "expires": expires,
        "users": users,
        "site": site,
    }


def sign(payload: dict, private_text: str) -> tuple[str, dict]:
    body = normalize(payload)
    head = PREFIX + "." + _b64u(json.dumps(body, separators=(",", ":")).encode())
    sig = private_key_from_text(private_text).sign(head.encode())
    return head + "." + _b64u(sig), body


def read(key: str, public_b64: str | None = None) -> dict:
    """Returns the payload. With a public key, also checks the signature and
    raises ValueError if it doesn't match. Doesn't check the dates."""
    parts = re.sub(r"\s+", "", key or "").split(".")
    if len(parts) != 3 or parts[0] != PREFIX:
        raise ValueError("That isn't a Threadwire license key.")
    if public_b64:
        pub = Ed25519PublicKey.from_public_bytes(base64.b64decode(public_b64))
        try:
            pub.verify(_unb64u(parts[2]), (parts[0] + "." + parts[1]).encode())
        except InvalidSignature as e:
            raise ValueError("The signature doesn't match.") from e
    return json.loads(_unb64u(parts[1]))
