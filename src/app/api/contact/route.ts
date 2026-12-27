import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { escapeHtml, sanitizeContactFields } from "@/lib/sanitize";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_BODY_BYTES = 10 * 1024;
const MAX_FIELD_LENGTHS = { name: 100, email: 254, subject: 150, message: 5000 };
const MIN_DWELL_MS = 2_500;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_SITE_URL,
  "http://localhost:3000",
  "http://localhost:3001",
  "https://localhost:3000",
  "https://localhost:3001",
].filter(Boolean);

function getCorsHeaders(request: NextRequest) {
  const origin = request.headers.get("origin") ?? "";
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed ?? "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function hashIp(ip: string): string {
  return createHash("sha256").update(ip).digest("hex").slice(0, 12);
}

function logSecurityEvent(event: string, ipHash: string, detail?: string) {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      event,
      ipHash,
      ...(detail ? { detail } : {}),
    }),
  );
}

function ok(corsHeaders: Record<string, string>) {
  return NextResponse.json(
    { success: true, message: "Message delivered successfully" },
    { status: 200, headers: corsHeaders },
  );
}

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(request) });
}

export async function POST(request: NextRequest) {
  const corsHeaders = getCorsHeaders(request);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const ipHash = hashIp(ip);

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    logSecurityEvent("contact_payload_too_large", ipHash, String(contentLength));
    return NextResponse.json(
      { success: false, message: "Payload too large" },
      { status: 413, headers: corsHeaders },
    );
  }

  const origin = request.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    logSecurityEvent("contact_bad_origin", ipHash);
    return NextResponse.json(
      { success: false, message: "Forbidden" },
      { status: 403, headers: corsHeaders },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    logSecurityEvent("contact_bad_json", ipHash);
    return NextResponse.json(
      { success: false, message: "Invalid JSON body" },
      { status: 400, headers: corsHeaders },
    );
  }

  try {
    if (body.website) {
      logSecurityEvent("contact_honeypot", ipHash);
      return ok(corsHeaders);
    }

    const elapsed = Number(body.elapsed);
    if (!Number.isFinite(elapsed) || elapsed < MIN_DWELL_MS) {
      logSecurityEvent("contact_too_fast", ipHash);
      return ok(corsHeaders);
    }

    const perIp = await checkRateLimit(`contact:${ip}`, {
      windowMs: 60_000,
      maxRequests: 5,
    });
    if (!perIp.allowed) {
      logSecurityEvent("contact_rate_limited_ip", ipHash);
      return NextResponse.json(
        { success: false, message: "Too many requests. Please try again later." },
        { status: 429, headers: { ...corsHeaders, "Retry-After": "60" } },
      );
    }

    const global = await checkRateLimit("contact:global", {
      windowMs: 3_600_000,
      maxRequests: 50,
    });
    if (!global.allowed) {
      logSecurityEvent("contact_rate_limited_global", ipHash);
      return NextResponse.json(
        { success: false, message: "Too many requests. Please try again later." },
        { status: 429, headers: { ...corsHeaders, "Retry-After": "3600" } },
      );
    }

    const raw = {
      name: typeof body.name === "string" ? body.name : "",
      email: typeof body.email === "string" ? body.email : "",
      subject: typeof body.subject === "string" ? body.subject : "",
      message: typeof body.message === "string" ? body.message : "",
    };
    for (const [field, value] of Object.entries(raw)) {
      const cap = MAX_FIELD_LENGTHS[field as keyof typeof MAX_FIELD_LENGTHS];
      if (value.length > cap) {
        logSecurityEvent("contact_field_too_long", ipHash, field);
        return NextResponse.json(
          { success: false, message: `${field} is too long` },
          { status: 400, headers: corsHeaders },
        );
      }
    }

    const { name, email, subject, message } = sanitizeContactFields(body);

    if (!name || !email || !subject || !message) {
      return NextResponse.json(
        { success: false, message: "All fields are required" },
        { status: 400, headers: corsHeaders },
      );
    }

    if (!EMAIL_RE.test(email)) {
      return NextResponse.json(
        { success: false, message: "Invalid email address" },
        { status: 400, headers: corsHeaders },
      );
    }

    const gmailUser = process.env.GMAIL_USER;
    const gmailPass = process.env.GMAIL_APP_PASSWORD;

    if (!gmailUser || !gmailPass) {
      return NextResponse.json(
        { success: false, message: "Email service not configured" },
        { status: 503, headers: corsHeaders },
      );
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailPass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
    });

    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeSubject = escapeHtml(subject);
    const safeMessage = escapeHtml(message);

    await transporter.sendMail({
      from: `"RY/OS Portfolio" <${gmailUser}>`,
      to: gmailUser,
      replyTo: email,
      subject: `[RY/OS] ${safeSubject}`,
      html: `
        <div style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px; background: #0B1017; color: #F5F7FA;">
          <div style="border-bottom: 1px solid rgba(56, 189, 248, 0.2); padding-bottom: 16px; margin-bottom: 24px;">
            <h1 style="font-size: 14px; color: #38BDF8; letter-spacing: 0.1em; margin: 0;">RY/OS INCOMING TRANSMISSION</h1>
          </div>
          <p style="color: #8B95A5; font-size: 12px; letter-spacing: 0.1em; margin-bottom: 4px;">FROM</p>
          <p style="margin: 0 0 16px; font-size: 16px;">${safeName} &lt;${safeEmail}&gt;</p>
          <p style="color: #8B95A5; font-size: 12px; letter-spacing: 0.1em; margin-bottom: 4px;">SUBJECT</p>
          <p style="margin: 0 0 16px; font-size: 16px;">${safeSubject}</p>
          <p style="color: #8B95A5; font-size: 12px; letter-spacing: 0.1em; margin-bottom: 4px;">MESSAGE</p>
          <div style="padding: 16px; background: rgba(56, 189, 248, 0.05); border: 1px solid rgba(56, 189, 248, 0.1); border-radius: 8px; font-size: 14px; line-height: 1.6; white-space: pre-wrap;">${safeMessage}</div>
          <div style="margin-top: 32px; padding-top: 16px; border-top: 1px solid rgba(56, 189, 248, 0.1); text-align: center;">
            <p style="color: #8B95A5; font-size: 10px; letter-spacing: 0.15em; margin: 0;">SENT VIA RY/OS PORTFOLIO</p>
          </div>
        </div>
      `,
    });

    logSecurityEvent("contact_accepted", ipHash);
    return ok(corsHeaders);
  } catch (error) {
    const rawMessage = error instanceof Error ? `${error.name}: ${error.message}` : "unknown";
    logSecurityEvent(
      "contact_error",
      ipHash,
      rawMessage.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[redacted]"),
    );
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500, headers: corsHeaders },
    );
  }
}
