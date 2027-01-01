export const RISK_LIMITS = {
  baseRiskPercent: 0.50,
  maximumRiskPercent: 1.00,
  dailyLossLimitPercent: 2.00,
  weeklyLossLimitPercent: 5.00,
  maximumTotalOpenRiskPercent: 1.50,
  maximumOpenPositions: 3
} as const;

export interface RiskCheckInput {
  accountEquity: number | null;
  entryPrice: number;
  stopPrice: number;
  riskPercent: number;
  dailyLossPct: number;
  weeklyLossPct: number;
  openPositions: number;
  totalOpenRiskPct: number;
  openOrdersRiskPct: number;
  emergencyStop: boolean;
  exchangeConnected: boolean;
}

export function checkPreTradeRisk(inp: RiskCheckInput): { ok: boolean; error?: string; quantity?: number } {
  if (inp.emergencyStop) return { ok: false, error: "Acil durdurma (Emergency Stop) aktif." };
  if (!inp.exchangeConnected) return { ok: false, error: "Borsa bağlantısı yok; yeni emir engellendi." };
  if (inp.accountEquity == null || !Number.isFinite(inp.accountEquity) || inp.accountEquity <= 0) {
    return { ok: false, error: "Doğrulanmış hesap bakiyesi yok." };
  }
  if (inp.stopPrice >= inp.entryPrice) return { ok: false, error: "Spot piyasada SHORT açılamaz (stop >= entry)." };
  if (inp.riskPercent <= 0 || inp.riskPercent > RISK_LIMITS.maximumRiskPercent) {
    return { ok: false, error: `Risk yüzdesi %${RISK_LIMITS.maximumRiskPercent} sınırını aşıyor.` };
  }
  if (inp.dailyLossPct >= RISK_LIMITS.dailyLossLimitPercent) return { ok: false, error: "Günlük %2.00 kayıp limiti aşıldı." };
  if (inp.weeklyLossPct >= RISK_LIMITS.weeklyLossLimitPercent) return { ok: false, error: "Haftalık %5.00 kayıp limiti aşıldı." };
  if (inp.openPositions >= RISK_LIMITS.maximumOpenPositions) return { ok: false, error: "Maksimum 3 açık pozisyon limiti doldu." };
  if (inp.totalOpenRiskPct + inp.openOrdersRiskPct + inp.riskPercent > RISK_LIMITS.maximumTotalOpenRiskPercent) {
    return { ok: false, error: "Toplam açık pozisyon + açık emir riski %1.50 sınırını aşıyor." };
  }
  const perUnitCost = inp.entryPrice * ((10 + 5) * 2 / 10000);
  const riskBudget = inp.accountEquity * (inp.riskPercent / 100);
  const quantity = riskBudget / (inp.entryPrice - inp.stopPrice + perUnitCost);
  return { ok: true, quantity };
}
