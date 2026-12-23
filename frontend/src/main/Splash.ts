// Startup window shown while the backend boots. The course stamp is shown here too.
import { stampLine } from "../shared/Stamp";

export const splashHtml = `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
  body { margin: 0; height: 100vh; display: flex; flex-direction: column; justify-content: center; gap: 14px;
    padding: 0 34px; box-sizing: border-box; background: radial-gradient(circle at 20% 0%, #15302b, #0a1113 70%);
    color: #e8f1ee; font-family: "Inter", "Segoe UI", system-ui, sans-serif; -webkit-app-region: drag; }
  .brand { color: #9cf26b; letter-spacing: .22em; font-size: 11px; font-weight: 700; }
  h1 { margin: 0; font-size: 26px; letter-spacing: -.02em; }
  .bar { height: 3px; border-radius: 2px; background: #1c2c2c; overflow: hidden; }
  .bar::after { content: ""; display: block; height: 100%; width: 35%; background: #9cf26b; animation: slide 1.2s ease-in-out infinite; }
  @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
  #status { color: #9db3ad; font-size: 13px; min-height: 1.3em; }
  .stamp { position: absolute; bottom: 14px; left: 34px; right: 34px; font-size: 9.5px; color: #6f8781; }
</style></head>
<body>
  <svg width="52" height="52" viewBox="16 16 480 480" aria-hidden="true">
    <rect x="16" y="16" width="480" height="480" rx="108" fill="#101816"/>
    <path d="M164 396V130H270A77 77 0 0 1 270 284H164M264 284L344 382" fill="none" stroke="#34d399" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="350" cy="389" r="50" fill="#f0b429" stroke="#101816" stroke-width="14"/>
  </svg>
  <div class="brand">RASTA AI</div>
  <h1>Delivery Control Tower</h1>
  <div class="bar"></div>
  <div id="status">Starting…</div>
  <div class="stamp">${stampLine}</div>
</body></html>`;
