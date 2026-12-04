import { describe, expect, it } from "vitest";
import {
  detectClientApp,
  detectExpired,
  detectProtection,
  extractScriptSources,
  extractStaticRedirects,
  extractTitle,
  stripNonVisible,
} from "@/lib/protection";

const base = {
  status: 200,
  headers: { "content-type": "text/html" },
  url: "https://auth.platorelay.com/a?d=TEST",
};

describe("stripNonVisible", () => {
  it("removes scripts, styles, comments, and tags", () => {
    const html =
      '<div>Hello <b>world</b></div><script>evil()</script><style>.a{}</style><!-- note -->';
    expect(stripNonVisible(html)).toBe("Hello world");
  });

  it("decodes common entities and collapses whitespace", () => {
    expect(stripNonVisible("<p>a&nbsp;b &amp; c</p>")).toBe("a b & c");
  });
});

describe("extractTitle", () => {
  it("extracts and trims the title", () => {
    expect(extractTitle("<html><head><title>  Hello &amp; World </title></head></html>")).toBe(
      "Hello & World",
    );
  });

  it("returns null when there is no title", () => {
    expect(extractTitle("<html><body>No title</body></html>")).toBeNull();
  });
});

describe("detectProtection", () => {
  it("does not flag a clean page", () => {
    const signal = detectProtection({
      ...base,
      body: "<html><title>Reward ready</title><body><p>Your link is ready.</p></body></html>",
    });
    expect(signal.detected).toBe(false);
    expect(signal.manualRequired).toBe(false);
    expect(signal.blocked).toBe(false);
  });

  it("detects CAPTCHA widgets", () => {
    const signal = detectProtection({
      ...base,
      body: '<form><div class="h-captcha" data-sitekey="x"></div></form>',
    });
    expect(signal.signals.captcha).toBe(true);
    expect(signal.manualRequired).toBe(true);
  });

  it("detects Cloudflare challenge markers", () => {
    const signal = detectProtection({
      ...base,
      headers: { "content-type": "text/html", "cf-mitigated": "challenge" },
      body: "<html><title>Just a moment...</title></html>",
    });
    expect(signal.signals.cloudflareChallenge).toBe(true);
    expect(signal.manualRequired).toBe(true);
  });

  it("detects login/password forms", () => {
    const signal = detectProtection({
      ...base,
      body: '<form action="/login"><input type="text" name="user"><input type="password" name="pass"></form>',
    });
    expect(signal.signals.loginForm).toBe(true);
    expect(signal.manualRequired).toBe(true);
  });

  it("treats HTTP 401 as manual authentication", () => {
    const signal = detectProtection({ ...base, status: 401, body: "Unauthorized" });
    expect(signal.signals.authStatus).toBe(true);
    expect(signal.manualRequired).toBe(true);
  });

  it("treats HTTP 403 with challenge text as blocked", () => {
    const signal = detectProtection({
      ...base,
      status: 403,
      headers: { "content-type": "text/html" },
      body: "<html><body>Access denied — you have been blocked</body></html>",
    });
    expect(signal.blocked).toBe(true);
  });

  it("treats HTTP 429 as blocked and rate limited", () => {
    const signal = detectProtection({ ...base, status: 429, body: "Too many requests" });
    expect(signal.signals.rateLimited).toBe(true);
    expect(signal.blocked).toBe(true);
  });
});

describe("detectExpired", () => {
  it("recognizes explicit expired-link text", () => {
    const result = detectExpired(
      200,
      "<html><body>This link has expired.</body></html>",
      "text/html",
    );
    expect(result.expired).toBe(true);
    expect(result.evidence).toMatch(/expired/i);
  });

  it("does not flag arbitrary JSON", () => {
    expect(detectExpired(200, '{"ok":true}', "application/json").expired).toBe(false);
  });

  it("ignores binary content types", () => {
    expect(detectExpired(200, "this link expired", "image/png").expired).toBe(false);
  });

  it("requires short or error responses for a positive match", () => {
    const largeBody = `<p>${"filler ".repeat(1_200)}</p><p>this link is expired</p>`;
    expect(detectExpired(200, largeBody, "text/html").expired).toBe(false);
    expect(detectExpired(404, largeBody, "text/html").expired).toBe(true);
  });
});

describe("static redirect extraction", () => {
  it("finds meta refresh destinations", () => {
    const redirects = extractStaticRedirects(
      '<meta http-equiv="refresh" content="0; url=/next">',
      "https://example.com/a",
    );
    expect(redirects).toEqual([{ url: "https://example.com/next", evidence: "meta_refresh" }]);
  });

  it("finds inline location assignments", () => {
    const redirects = extractStaticRedirects(
      '<script>window.location.href = "https://example.com/next";</script>',
      "https://example.com/a",
    );
    expect(redirects).toEqual([{ url: "https://example.com/next", evidence: "inline_script" }]);
  });

  it("skips javascript and data URLs", () => {
    const redirects = extractStaticRedirects(
      '<script>location.href = "javascript:alert(1)"</script>' +
        '<meta http-equiv="refresh" content="0;url=data:text/html,x">',
      "https://example.com/a",
    );
    expect(redirects).toEqual([]);
  });

  it("caps extracted redirects at three and de-duplicates", () => {
    const html = [1, 2, 3, 4]
      .map((n) => `<script>location.href = "/next-${n}"</script>`)
      .join("") + '<script>location.href = "/next-1"</script>';
    const redirects = extractStaticRedirects(html, "https://example.com/a");
    expect(redirects).toHaveLength(3);
  });
});

describe("script source extraction", () => {
  it("keeps only same-origin absolute or relative scripts", () => {
    const html = `
      <script src="/assets/app.js"></script>
      <script src="https://example.com/absolute.js"></script>
      <script src="https://cdn.other.test/vendor.js"></script>
      <script src="javascript:alert(1)"></script>
    `;
    expect(extractScriptSources(html, "https://example.com/a")).toEqual([
      "https://example.com/assets/app.js",
      "https://example.com/absolute.js",
    ]);
  });
});

describe("client-side app detection", () => {
  it("detects a sparse Vite/React shell", () => {
    const html = `<!doctype html><html><head><title>Platoboost</title>
      <script type="module" crossorigin src="/assets/index-abc123.js"></script>
      </head><body><div id="root"></div></body></html>`;
    const info = detectClientApp(html, { "content-type": "text/html" }, base.url, "Platoboost");
    expect(info.detected).toBe(true);
    expect(info.frameworkHints).toContain("Vite-style bundle");
    expect(info.scriptCount).toBe(1);
    expect(info.notes.join(" ")).toMatch(/cannot be proven/i);
  });

  it("does not flag a normal content page", () => {
    const html = `<html><head><title>Article</title></head><body>
      <h1>A genuinely long article</h1>
      <p>${"Content paragraph. ".repeat(80)}</p>
      </body></html>`;
    const info = detectClientApp(html, { "content-type": "text/html" }, base.url, "Article");
    expect(info.detected).toBe(false);
  });

  it("detects a Next.js shell through __NEXT_DATA__", () => {
    const html = '<html><body><script id="__NEXT_DATA__" type="application/json">{}</script></body></html>';
    expect(detectClientApp(html, {}, base.url, null).detected).toBe(true);
  });
});
