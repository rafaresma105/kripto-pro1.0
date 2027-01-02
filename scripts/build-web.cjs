const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const requiredFiles = [
  "index.html",
  "sw.js",
  "manifest.json",
  "icon-192.png",
  "icon-512.png"
];

function fail(message) {
  console.error("[build:web] " + message);
  process.exitCode = 1;
}

try {
  for (const name of requiredFiles) {
    const source = path.join(root, name);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
      throw new Error("Gerekli web dosyası bulunamadı: " + name);
    }
  }

  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });

  for (const name of requiredFiles) {
    fs.copyFileSync(path.join(root, name), path.join(dist, name));
  }

  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(dist, "manifest.json"), "utf8"));
  if (!/<head\b/i.test(html)) throw new Error("index.html head etiketi içermiyor.");
  if (!/<link\b[^>]*rel=["']manifest["']/i.test(html)) throw new Error("PWA manifest bağlantısı eksik.");
  if (!manifest.icons || manifest.icons.length < 2) throw new Error("PWA ikonları eksik.");
  if (!fs.statSync(path.join(dist, "icon-192.png")).size || !fs.statSync(path.join(dist, "icon-512.png")).size) {
    throw new Error("PWA ikon dosyaları boş.");
  }

  const buildSha = process.env.GITHUB_SHA || "local";
  const builtHtmlPath = path.join(dist, "index.html");
  const builtHtml = fs.readFileSync(builtHtmlPath, "utf8");
  const buildMarker = '<script>window.__KRIPTO_BUILD_SHA__ = "' + buildSha + '";</script>';
  fs.writeFileSync(builtHtmlPath, builtHtml.replace("</head>", buildMarker + "\\n</head>"), "utf8");

  console.log("[build:web] " + requiredFiles.length + " dosya dist/ içine kopyalandı.");
  console.log("[build:web] PWA manifest ve ikonlar doğrulandı.");
} catch (error) {
  fail(error && error.message ? error.message : String(error));
}
