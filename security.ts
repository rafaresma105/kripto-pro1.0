import crypto from "crypto";

const ALGO = "aes-256-gcm";

export function encryptSecret(plaintext: string, masterKeyHex: string): string {
  const key = Buffer.from(masterKeyHex, "hex");
  if (key.length !== 32) throw new Error("MASTER_ENCRYPTION_KEY 32 byte (64 hex karakter) olmalıdır.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptSecret(payload: string, masterKeyHex: string): string {
  const key = Buffer.from(masterKeyHex, "hex");
  if (key.length !== 32) throw new Error("MASTER_ENCRYPTION_KEY 32 byte (64 hex karakter) olmalıdır.");
  const parts = payload.split(":");
  if (parts.length !== 3) throw new Error("Geçersiz şifreli veri formatı.");
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
  return dec.toString("utf8");
}

export function redactSecrets(input: string): string {
  return String(input || "")
    .replace(/(signature=)[a-f0-9]+/gi, "$1[REDACTED]")
    .replace(/(X-MBX-APIKEY["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[REDACTED]")
    .replace(/(apiSecret["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[REDACTED]")
    .replace(/(apiKey["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[REDACTED]");
}

export function signBinanceQuery(queryString: string, apiSecret: string): string {
  return crypto.createHmac("sha256", apiSecret).update(queryString).digest("hex");
}
