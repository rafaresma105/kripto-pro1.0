export type TradingMode = "LIVE_MARKET_DATA" | "PAPER_TRADING" | "LIVE_TRADING";

export interface OrderRequest {
  idempotencyKey: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  mode: TradingMode;
}

export class OrderManager {
  private seenKeys = new Map<string, { status: string; createdAt: number }>();
  public emergencyStop = false;

  triggerEmergencyStop(): void {
    this.emergencyStop = true;
  }

  resetEmergencyStop(): void {
    this.emergencyStop = false;
  }

  submit(req: OrderRequest): { ok: boolean; status: string; duplicate?: boolean; error?: string } {
    if (this.emergencyStop) return { ok: false, status: "BLOCKED", error: "Acil durdurma aktif." };
    if (!req.idempotencyKey || req.idempotencyKey.length < 8) {
      return { ok: false, status: "REJECTED", error: "Geçerli idempotencyKey zorunludur." };
    }
    if (this.seenKeys.has(req.idempotencyKey)) {
      return { ok: false, status: "DUPLICATE_BLOCKED", duplicate: true, error: "Mükerrer emir idempotency kontrolüyle engellendi." };
    }
    if (req.mode === "LIVE_MARKET_DATA") {
      return { ok: false, status: "MODE_READONLY", error: "LIVE_MARKET_DATA modunda emir gönderilemez." };
    }
    this.seenKeys.set(req.idempotencyKey, { status: req.mode === "PAPER_TRADING" ? "PAPER_ACCEPTED" : "PENDING_EXCHANGE_CHECK", createdAt: Date.now() });
    return { ok: true, status: req.mode === "PAPER_TRADING" ? "PAPER_ACCEPTED" : "PENDING_EXCHANGE_CHECK" };
  }
}
