import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { OrderManager } from "./execution/orderManager";
import { checkPreTradeRisk } from "./risk/riskGuard";
import { redactSecrets } from "./services/security";

const app = express();
const orders = new OrderManager();

app.use(helmet());
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || "https://rafaresma105.github.io", credentials: true }));
app.use(express.json({ limit: "64kb" }));
app.use(rateLimit({ windowMs: 60_000, max: 60 }));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    version: "9.0.0",
    defaultMode: "PAPER_TRADING",
    liveTradingEnabled: process.env.ENABLE_LIVE_TRADING === "true",
    emergencyStop: orders.emergencyStop
  });
});

app.post("/api/emergency-stop", (_req, res) => {
  orders.triggerEmergencyStop();
  res.json({ ok: true, emergencyStop: true, message: "Acil durdurma etkinleştirildi; tüm yeni emirler durduruldu." });
});

app.post("/api/orders", (req, res) => {
  const { idempotencyKey, symbol, side, quantity, price, mode, riskInput } = req.body || {};
  const activeMode = mode === "LIVE_TRADING" && process.env.ENABLE_LIVE_TRADING === "true" ? "LIVE_TRADING" : "PAPER_TRADING";
  if (activeMode === "LIVE_TRADING") {
    const riskRes = checkPreTradeRisk({ ...riskInput, emergencyStop: orders.emergencyStop });
    if (!riskRes.ok) return res.status(400).json({ ok: false, error: redactSecrets(riskRes.error || "Risk reddi") });
  }
  const out = orders.submit({ idempotencyKey, symbol, side, quantity, price, mode: activeMode });
  return res.status(out.ok ? 200 : 409).json(out);
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => console.log(`Kripto Pro V9 Backend listening on :${port}`));
