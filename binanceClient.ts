import { signBinanceQuery, redactSecrets } from "../services/security";

export interface BinanceConfig {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  recvWindow?: number;
}

export class BinanceSpotClient {
  constructor(private cfg: BinanceConfig) {}

  async verifyPermissionsAndBalance(): Promise<{ ok: boolean; withdrawEnabled: boolean; balances: Record<string, number>; error?: string }> {
    const ts = Date.now();
    const qs = `timestamp=${ts}&recvWindow=${this.cfg.recvWindow ?? 5000}`;
    const sig = signBinanceQuery(qs, this.cfg.apiSecret);
    try {
      const res = await fetch(`${this.cfg.baseUrl}/api/v3/account?${qs}&signature=${sig}`, {
        headers: { "X-MBX-APIKEY": this.cfg.apiKey },
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) return { ok: false, withdrawEnabled: false, balances: {}, error: redactSecrets(`HTTP ${res.status}`) };
      const data: any = await res.json();
      const withdrawEnabled = Boolean(data.canWithdraw);
      if (withdrawEnabled) {
        return { ok: false, withdrawEnabled: true, balances: {}, error: "GÜVENLİK ENGELİ: API anahtarında para çekme (Withdrawal) yetkisi kapalı olmalıdır." };
      }
      const balances: Record<string, number> = {};
      for (const b of data.balances || []) {
        const free = parseFloat(b.free);
        if (free > 0) balances[b.asset] = free;
      }
      return { ok: true, withdrawEnabled: false, balances };
    } catch (e: any) {
      return { ok: false, withdrawEnabled: false, balances: {}, error: redactSecrets(e?.message || "Bağlantı hatası") };
    }
  }
}
