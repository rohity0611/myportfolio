import { test, expect } from "@playwright/test";

const SITE = "https://myportfolio-mioefmmf9-rohit-612.vercel.app";

test.describe("Security headers", () => {
  test("homepage sends hardened headers", async ({ request }) => {
    const res = await request.get("/");
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h["x-powered-by"]).toBeUndefined();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-xss-protection"]).toBe("0");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["cross-origin-resource-policy"]).toBe("same-origin");
    const csp = h["content-security-policy"] ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  test("production CSP has no unsafe-eval", async ({ request }) => {
    test.skip(
      process.env.CSP_STRICT !== "1",
      "strict CSP only applies to production builds; run with CSP_STRICT=1 against next start",
    );
    const res = await request.get("/");
    expect(res.headers()["content-security-policy"]).not.toContain("unsafe-eval");
  });
});

test.describe("Security endpoints", () => {
  test("security.txt is served", async ({ request }) => {
    const res = await request.get("/.well-known/security.txt");
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain("Contact:");
  });

  test("sitemap uses canonical site URL", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain(`${SITE}/about`);
    expect(xml).not.toContain("case-studies");
    expect(xml).not.toContain(`${SITE}//`);
  });

  test("robots.txt points at canonical sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });
});

test.describe("View-only resume", () => {
  test("/resume serves PDF with inline disposition", async ({ request }) => {
    const res = await request.get("/resume");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("pdf");
    expect(res.headers()["content-disposition"]).toContain("inline");
    expect(res.headers()["content-disposition"]).not.toContain("attachment");
  });

  test("raw CV path returns 404", async ({ request }) => {
    const res = await request.get("/certificates/Rohit-Yadav-CV.pdf");
    expect(res.status()).toBe(404);
  });

  test("no page links directly to the raw CV file", async ({ request }) => {
    const res = await request.get("/");
    const html = await res.text();
    expect(html).not.toContain("/certificates/Rohit-Yadav-CV.pdf");
    expect(html).toContain('href="/resume"');
  });
});

test.describe("Portfolio URL", () => {
  test("footer exposes portfolio link", async ({ request }) => {
    const res = await request.get("/");
    const html = await res.text();
    expect(html).toContain(`href="${SITE}"`);
  });

  test("contact page exposes portfolio channel", async ({ request }) => {
    const res = await request.get("/contact");
    const html = await res.text();
    expect(html).toContain(`href="${SITE}"`);
    expect(html).toContain("PORTFOLIO");
  });
});

test.describe("Contact API hardening", () => {
  const url = "/api/contact";
  const payload = JSON.stringify({
    name: "Sec Test",
    email: "sec@example.com",
    subject: "hello",
    message: "testing one two three",
    elapsed: 99999,
  });

  test("disallowed origin is rejected with 403", async ({ request }) => {
    const res = await request.post(url, {
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      data: payload,
    });
    expect(res.status()).toBe(403);
  });

  test("allowed origin passes origin check", async ({ request, baseURL }) => {
    const res = await request.post(url, {
      headers: { Origin: baseURL ?? "", "Content-Type": "application/json" },
      data: JSON.stringify({ website: "spam", elapsed: 99999 }),
    });
    expect(res.status()).toBe(200);
  });

  test("honeypot submissions are silently accepted", async ({ request }) => {
    const res = await request.post(url, {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify({
        name: "bot",
        email: "bot@example.com",
        subject: "buy",
        message: "spam",
        website: "spam.example",
        elapsed: 99999,
      }),
    });
    expect(res.status()).toBe(200);
  });

  test("submissions faster than dwell time are silently dropped", async ({ request }) => {
    const res = await request.post(url, {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify({
        name: "fast",
        email: "fast@example.com",
        subject: "hi",
        message: "fast message",
        elapsed: 10,
      }),
    });
    expect(res.status()).toBe(200);
  });

  test("malformed JSON is rejected with 400", async ({ request }) => {
    const res = await request.post(url, {
      headers: { "Content-Type": "application/json" },
      data: '{"name":broken',
    });
    expect(res.status()).toBe(400);
  });

  test("oversized payload is rejected with 413", async ({ request }) => {
    const res = await request.post(url, {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify({ message: "x".repeat(11 * 1024) }),
    });
    expect(res.status()).toBe(413);
  });

  test("CORS preflight succeeds for allowed origin", async ({ request, baseURL }) => {
    const res = await request.fetch(url, {
      method: "OPTIONS",
      headers: { Origin: baseURL ?? "" },
    });
    expect(res.status()).toBe(204);
    expect(res.headers()["access-control-allow-origin"]).toBeTruthy();
  });
});
