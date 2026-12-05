# VeriChain Agent

**Browser-Native Zero-Trust Cryptographic Delegation & Monotonic Scope Attenuation**

VeriChain Agent delivers sub-15ms client-side cryptographic intent verification using the W3C WebCrypto API (`ECDSA P-256`), RFC 8785 JSON Canonicalization Scheme (JCS), and monotonic scope attenuation to prevent cross-agent confused-deputy privilege escalation and indirect prompt injection (`OWASP LLM01:2025`).

## Quick Start (Zero Dependencies)

Serve the directory over HTTP/HTTPS (required for native ES6 `type="module"` CORS compliance):

```bash
python -m http.server 8080
```

- **SOC Dashboard**: `http://localhost:8080/index.html`
- **Automated Self-Test Suite**: `http://localhost:8080/index.html?test=true`
- **Offline Receipt Verifier**: `http://localhost:8080/verify-receipt.html`

## Chrome Manifest V3 Bridge

1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.

## Architecture

- `crypto-engine.js`: Non-extractable `ECDSA P-256` keypairs, RFC 8785 canonicalization, SHA-256 digests, and Base64URL signatures.
- `delegation-chain.js`: Monotonic scope attenuation validator, parent hash-chain walk, and L1/L2 (Memory + IndexedDB) CRL.
- `simulator.js`: Scenarios A (Valid Delegation), B (Confused-Deputy Blocked), C (Emergency Kill-Switch), and optional BYOK Gemini 2.5 Flash mode.
- `dashboard-ui.js`: Tripartite SOC UI, debounced SVG DAG visualizer, 100-entry ring-buffered audit log, and Tamper-Live Playground.
- `tests.js`: Automated in-browser test suite (`TC-001` through `TC-005`).
