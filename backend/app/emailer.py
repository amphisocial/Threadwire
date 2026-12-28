from __future__ import annotations

import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from .config import settings


def send_invite_email(to_email: str, org_name: str, inviter_name: str, accept_url: str) -> bool:
    if not (settings.smtp_host and settings.smtp_user and settings.smtp_pass):
        return False

    org = org_name or "your team"
    inviter = inviter_name or "An admin"

    body_text = (
        f"{inviter} has invited you to join {org} on Threadwire.\n\n"
        f"Accept your invite: {accept_url}\n\n"
        f"You'll accept the Threadwire Terms of Service and set up two-step sign-in with an authenticator app.\n"
        f"This link expires in 7 days."
    )
    body_html = f"""\
<div style="font-family:Arial,Helvetica,sans-serif;background:#08090d;padding:32px">
  <div style="max-width:520px;margin:0 auto;background:#13181f;border:1px solid #252d3d;border-radius:14px;overflow:hidden">
    <div style="padding:22px 28px;border-bottom:1px solid #252d3d">
      <span style="color:#f0f4f8;font-size:19px;font-weight:800">Threadwire</span>
    </div>
    <div style="padding:28px">
      <h1 style="color:#f0f4f8;font-size:21px;margin:0 0 12px">You have been invited</h1>
      <p style="color:#b8c5d6;font-size:15px;line-height:1.6;margin:0 0 24px">
        <b style="color:#f0f4f8">{inviter}</b> has invited you to join
        <b style="color:#ff9a4d">{org}</b> on Threadwire.
      </p>
      <p style="color:#b8c5d6;font-size:14px;line-height:1.6;margin:0 0 24px">
        When you accept, you'll agree to the Threadwire Terms of Service and set up two-step sign-in with an authenticator app on your phone.
      </p>
      <a href="{accept_url}" style="display:inline-block;background:#ff9a4d;color:#150b02;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:10px;font-size:15px">Accept invitation</a>
      <p style="color:#7a8fa8;font-size:12px;margin:24px 0 0">This link expires in 7 days. If you did not expect this you can ignore this email.</p>
    </div>
  </div>
</div>"""

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"You are invited to join {org} on Threadwire"
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = to_email
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    msg.attach(MIMEText(body_html, "html", "utf-8"))

    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.starttls(context=ctx)
            s.login(settings.smtp_user, settings.smtp_pass)
            s.send_message(msg)
        return True
    except Exception as e:
        print(f"SMTP invite error: {e}", flush=True)
        return False


def send_portal_invite_email(to_email: str, org_name: str, inviter_name: str, customer_name: str,
                             accept_url: str) -> bool:
    """Invite someone from one of a Threadwire customer's own customers to
    that company's customer portal in Threadwire Docs."""
    import html as _html
    if not (settings.smtp_host and settings.smtp_user and settings.smtp_pass):
        return False
    org = _html.escape(org_name or "Your supplier")
    inviter = _html.escape(inviter_name or "An admin")
    cust = _html.escape(customer_name or "your company")
    body_text = (
        f"{inviter_name or 'An admin'} at {org_name} has invited you to their customer portal on Threadwire, "
        f"for {customer_name}.\n\n"
        f"In the portal you can see the drawings, BOMs and other documents {org_name} shares with "
        f"{customer_name}, and send them your own.\n\n"
        f"Accept your invite: {accept_url}\n\n"
        f"You'll accept the Threadwire Terms of Service and set up two-step sign-in with an authenticator app.\n"
        f"This link expires in 7 days. If you did not expect this you can ignore this email."
    )
    body_html = f"""\
<div style="font-family:Arial,Helvetica,sans-serif;background:#08090d;padding:32px">
  <div style="max-width:520px;margin:0 auto;background:#13181f;border:1px solid #252d3d;border-radius:14px;overflow:hidden">
    <div style="padding:22px 28px;border-bottom:1px solid #252d3d">
      <span style="color:#f0f4f8;font-size:19px;font-weight:800">Threadwire</span>
    </div>
    <div style="padding:28px">
      <h1 style="color:#f0f4f8;font-size:21px;margin:0 0 12px">You're invited to a customer portal</h1>
      <p style="color:#b8c5d6;font-size:15px;line-height:1.6;margin:0 0 14px">
        <b style="color:#f0f4f8">{inviter}</b> at <b style="color:#ff9a4d">{org}</b> has invited you to their
        customer portal for <b style="color:#f0f4f8">{cust}</b>.
      </p>
      <p style="color:#b8c5d6;font-size:14px;line-height:1.6;margin:0 0 24px">
        You'll see the drawings, BOMs and other documents {org} shares with {cust}, and you can send them your own.
        When you accept, you'll agree to the Threadwire Terms of Service and set up two-step sign-in with an authenticator app.
      </p>
      <a href="{accept_url}" style="display:inline-block;background:#ff9a4d;color:#150b02;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:10px;font-size:15px">Accept invitation</a>
      <p style="color:#7a8fa8;font-size:12px;margin:24px 0 0">This link expires in 7 days. If you did not expect this you can ignore this email.</p>
    </div>
  </div>
</div>"""
    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"{org_name} invited you to their customer portal on Threadwire"
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = to_email
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    msg.attach(MIMEText(body_html, "html", "utf-8"))
    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.starttls(context=ctx)
            s.login(settings.smtp_user, settings.smtp_pass)
            s.send_message(msg)
        return True
    except Exception as e:
        print(f"SMTP portal invite error: {e}", flush=True)
        return False


def send_contact_email(company: str, name: str, email: str, phone: str,
                       preferred_contact: str, website: str) -> bool:
    if not (settings.smtp_host and settings.smtp_user and settings.smtp_pass):
        return False

    recipients = [r.strip() for r in settings.contact_recipients.split(",") if r.strip()]
    if not recipients:
        return False

    phone_display = phone if phone else "Not provided"
    website_display = website if website else "Not provided"

    body_text = (
        f"New contact form submission from threadwire.ai\n\n"
        f"Company:            {company}\n"
        f"Name:               {name}\n"
        f"Email:              {email}\n"
        f"Phone:              {phone_display}\n"
        f"Preferred contact:  {preferred_contact}\n"
        f"Website:            {website_display}\n"
    )
    body_html = f"""\
<div style="font-family:Arial,Helvetica,sans-serif;background:#08090d;padding:32px">
  <div style="max-width:560px;margin:0 auto;background:#13181f;border:1px solid #252d3d;border-radius:14px;overflow:hidden">
    <div style="padding:20px 28px;border-bottom:1px solid #252d3d">
      <span style="color:#f0f4f8;font-size:18px;font-weight:800">Threadwire</span>
      <span style="color:#7a8fa8;font-size:13px"> - New contact request</span>
    </div>
    <div style="padding:28px">
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr><td style="padding:7px 0;color:#7a8fa8;width:160px">Company</td><td style="color:#f0f4f8;font-weight:600">{company}</td></tr>
        <tr><td style="padding:7px 0;color:#7a8fa8">Name</td><td style="color:#f0f4f8">{name}</td></tr>
        <tr><td style="padding:7px 0;color:#7a8fa8">Email</td><td><a href="mailto:{email}" style="color:#ff9a4d">{email}</a></td></tr>
        <tr><td style="padding:7px 0;color:#7a8fa8">Phone</td><td style="color:#b8c5d6">{phone_display}</td></tr>
        <tr><td style="padding:7px 0;color:#7a8fa8">Preferred contact</td><td style="color:#b8c5d6">{preferred_contact}</td></tr>
        <tr><td style="padding:7px 0;color:#7a8fa8">Website</td><td style="color:#b8c5d6">{website_display}</td></tr>
      </table>
    </div>
  </div>
</div>"""

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"Contact request from {name} at {company}"
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = ", ".join(recipients)
    msg["Reply-To"] = email
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    msg.attach(MIMEText(body_html, "html", "utf-8"))

    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.starttls(context=ctx)
            s.login(settings.smtp_user, settings.smtp_pass)
            s.send_message(msg)
        return True
    except Exception as e:
        print(f"SMTP contact error: {e}", flush=True)
        return False


def send_password_reset_email(to_email: str, full_name: str, reset_url: str, minutes: int) -> bool:
    """Send a one-time password reset link. Returns False when SMTP isn't set up."""
    if not (settings.smtp_host and settings.smtp_user and settings.smtp_pass):
        return False
    import html as _html

    hello = f"Hi {full_name}," if full_name else "Hi,"
    body_text = (
        f"{hello}\n\n"
        f"Someone asked to reset the password for your Threadwire account.\n\n"
        f"Choose a new password: {reset_url}\n\n"
        f"This link works once and expires in {minutes} minutes. "
        f"If you didn't ask for this, you can ignore this email and your password stays the same."
    )
    body_html = f"""\
<div style="font-family:Arial,Helvetica,sans-serif;background:#F4F6FA;padding:32px">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #DCE3EC;border-radius:14px;overflow:hidden">
    <div style="padding:22px 28px;border-bottom:1px solid #DCE3EC">
      <span style="color:#13233A;font-size:19px;font-weight:800">Threadwire</span>
    </div>
    <div style="padding:28px">
      <h1 style="color:#15222D;font-size:21px;margin:0 0 12px">Reset your password</h1>
      <p style="color:#47606F;font-size:15px;line-height:1.6;margin:0 0 24px">
        {_html.escape(hello)} someone asked to reset the password for your Threadwire account.
      </p>
      <a href="{_html.escape(reset_url, quote=True)}" style="display:inline-block;background:#13233A;color:#ffffff;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:10px;font-size:15px">Choose a new password</a>
      <p style="color:#7a8fa8;font-size:12px;line-height:1.5;margin:24px 0 0">This link works once and expires in {minutes} minutes. If you didn't ask for this, ignore this email and your password stays the same.</p>
    </div>
  </div>
</div>"""

    msg = MIMEMultipart("alternative")
    msg["Subject"] = "Reset your Threadwire password"
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = to_email
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    msg.attach(MIMEText(body_html, "html", "utf-8"))

    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.starttls(context=ctx)
            s.login(settings.smtp_user, settings.smtp_pass)
            s.send_message(msg)
        return True
    except Exception as e:
        print(f"SMTP reset error: {e}", flush=True)
        return False


def send_join_request_email(to_email: str, org_name: str, requester_name: str,
                            requester_email: str, review_url: str) -> bool:
    """Tell a company admin that someone signed up asking to join their company.
    Returns False when SMTP isn't set up (the request still waits in Users)."""
    if not (settings.smtp_host and settings.smtp_user and settings.smtp_pass):
        return False
    import html as _html

    who = f"{requester_name} ({requester_email})" if requester_name else requester_email
    body_text = (
        f"{who} signed up for Threadwire and asked to join {org_name}.\n\n"
        f"They can't sign in until an admin approves them. Approve or decline: {review_url}\n\n"
        f"If you don't know this person, decline the request."
    )
    body_html = f"""\
<div style="font-family:Arial,Helvetica,sans-serif;background:#F4F6FA;padding:32px">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #DCE3EC;border-radius:14px;overflow:hidden">
    <div style="padding:22px 28px;border-bottom:1px solid #DCE3EC">
      <span style="color:#13233A;font-size:19px;font-weight:800">Threadwire</span>
    </div>
    <div style="padding:28px">
      <h1 style="color:#15222D;font-size:21px;margin:0 0 12px">Someone asked to join {_html.escape(org_name)}</h1>
      <p style="color:#47606F;font-size:15px;line-height:1.6;margin:0 0 24px">
        {_html.escape(who)} signed up and asked to join your company. They can't sign in until an admin approves them.
      </p>
      <a href="{_html.escape(review_url, quote=True)}" style="display:inline-block;background:#13233A;color:#ffffff;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:10px;font-size:15px">Review the request</a>
      <p style="color:#7a8fa8;font-size:12px;line-height:1.5;margin:24px 0 0">If you don't know this person, decline the request.</p>
    </div>
  </div>
</div>"""

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"{requester_email} asked to join {org_name} on Threadwire"
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = to_email
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    msg.attach(MIMEText(body_html, "html", "utf-8"))

    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.starttls(context=ctx)
            s.login(settings.smtp_user, settings.smtp_pass)
            s.send_message(msg)
        return True
    except Exception as e:
        print(f"SMTP join request error: {e}", flush=True)
        return False
