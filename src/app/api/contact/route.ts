import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { escapeHtml, sanitizeContactFields } from "@/lib/sanitize";
import { checkRateLimit } from "@/lib/rate-limit";

const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_SITE_URL,
  "http://localhost:3000",
  "https://localhost:3000",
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

export async function OPTIONS(request: NextRequest) {
  return NextResponse.json(null, { status: 204, headers: getCorsHeaders(request) });
}

export async function POST(request: NextRequest) {
  const corsHeaders = getCorsHeaders(request);

  try {
    const body = await request.json();

    if (body.website) {
      return NextResponse.json(
        { success: true, message: "Message delivered successfully" },
        { status: 200, headers: corsHeaders },
      );
    }

    const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
    const { allowed, remaining } = checkRateLimit(`contact:${ip}`, {
      windowMs: 60_000,
      maxRequests: 5,
    });

    if (!allowed) {
      return NextResponse.json(
        { success: false, message: "Too many requests. Please try again later." },
        { status: 429, headers: { ...corsHeaders, "Retry-After": "60" } },
      );
    }

    const { name, email, subject, message } = sanitizeContactFields(body);

    if (!name || !email || !subject || !message) {
      return NextResponse.json(
        { success: false, message: "All fields are required" },
        { status: 400, headers: corsHeaders },
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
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

    return NextResponse.json(
      { success: true, message: "Message delivered successfully" },
      { status: 200, headers: corsHeaders },
    );
  } catch {
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500, headers: corsHeaders },
    );
  }
}
