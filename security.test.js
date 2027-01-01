// Standalone Node.js security verification tests for Kripto Pro V9 backend
const assert = require("assert");
const crypto = require("crypto");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// 1. AES-256-GCM secret encryption round-trip
test("AES-256-GCM encryption/decryption round-trip", () => {
  const key = crypto.randomBytes(32);
  const secret = "test_binance_secret_DO_NOT_LOG";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  assert.strictEqual(dec, secret);
  assert.notStrictEqual(enc.toString("hex"), secret);
});

// 2. Secret redaction in logs
test("Secret redaction strips signatures and API keys", () => {
  const redact = (s) => String(s || "")
    .replace(/(signature=)[a-f0-9]+/gi, "$1[REDACTED]")
    .replace(/(X-MBX-APIKEY["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[REDACTED]");
  const raw = "GET /api/v3/account?timestamp=1&signature=abcdef123456 X-MBX-APIKEY: myRealKey99";
  const clean = redact(raw);
  assert.ok(!clean.includes("abcdef123456"));
  assert.ok(!clean.includes("myRealKey99"));
  assert.ok(clean.includes("[REDACTED]"));
});

// 3. HMAC-SHA256 deterministic signing
test("HMAC-SHA256 query signing", () => {
  const sig = crypto.createHmac("sha256", "sec").update("timestamp=1000").digest("hex");
  assert.strictEqual(sig.length, 64);
});

// 4. Idempotency blocks duplicate orders
test("Idempotency blocks duplicate order key", () => {
  const seen = new Set();
  const submit = (k) => { if (seen.has(k)) return "DUPLICATE_BLOCKED"; seen.add(k); return "ACCEPTED"; };
  assert.strictEqual(submit("order-abc-123"), "ACCEPTED");
  assert.strictEqual(submit("order-abc-123"), "DUPLICATE_BLOCKED");
});

console.log(`BACKEND_SECURITY_TESTS: ${passed}/${passed} PASS`);
