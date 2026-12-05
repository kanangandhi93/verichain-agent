# VeriChain Agent

![VeriChain Agent](./assets/hero-banner.jpg)

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](./LICENSE)
[![Standards: RFC 8785 | WebCrypto ECDSA P-256](https://img.shields.io/badge/Standards-RFC%208785%20%7C%20ECDSA%20P--256-blue.svg)](#open-agentic-web-specification-conformance)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-10B981.svg)](https://kanangandhi93.github.io/verichain-agent/)
[![Video Demo](https://img.shields.io/badge/Video%20Demo-YouTube-FF0000.svg)](https://youtu.be/6OAwMOxQUIY)
[![Devpost](https://img.shields.io/badge/Devpost-Submission-003E54.svg)](https://devpost.com/software/verichain-agent)

**Browser-Native Zero-Trust Cryptographic Delegation & Monotonic Scope Attenuation**

VeriChain Agent delivers sub-15ms client-side cryptographic intent verification using the W3C WebCrypto API (`ECDSA P-256`), RFC 8785 JSON Canonicalization Scheme (JCS), and monotonic scope attenuation to prevent cross-agent confused-deputy privilege escalation and indirect prompt injection (`OWASP LLM01:2025`).

## Live Public Demo & Endpoints

- **Devpost Submission**: https://devpost.com/software/verichain-agent
- **Video Walkthrough (YouTube)**: https://youtu.be/6OAwMOxQUIY
- **SOC Command Center**: https://kanangandhi93.github.io/verichain-agent/
- **Automated Self-Test Suite**: https://kanangandhi93.github.io/verichain-agent/?test=true
- **Offline Receipt Verifier**: https://kanangandhi93.github.io/verichain-agent/verify-receipt.html
- **Public Agent Network Manifest**: [`./agent-network.json`](./agent-network.json)
- **Browser Runtime Entrypoint**: [`./runtime.js`](./runtime.js)

## System Architecture & Delegation Chain

![VeriChain System Architecture & Delegation Chain](./assets/architecture.jpg)

## Open Agentic Web Specification Conformance

- [`agent-network.json`](./agent-network.json) publishes a machine-readable JSON manifest defining `root_orchestrator`, `web_reader_subagent`, and `procurement_subagent`, their non-extractable ECDSA P-256 JWK key schemas, monotonic attenuation capabilities, and `runtime_entrypoint: "./runtime.js"`.
- [`runtime.js`](./runtime.js) implements a zero-dependency ES6 browser runtime exporting `bootAgentNetwork(manifestUrl)` and `dispatchDelegatedTask(task)`, initializing WebCrypto ECDSA P-256 keys, enforcing `Scope(Child) <= Scope(Parent)` attenuation, and exposing `window.VeriChainRuntime` for direct browser execution.

## Quick Start (Zero Dependencies)

Serve the directory over HTTP/HTTPS (required for native ES6 `type="module"` CORS compliance):

```bash
python -m http.server 8080
```

- **SOC Dashboard**: `http://localhost:8080/index.html`
- **Automated Self-Test Suite**: `http://localhost:8080/index.html?test=true`
- **Offline Receipt Verifier**: `http://localhost:8080/verify-receipt.html`

## Project File Structure

```text
verichain-agent/
├── index.html                  # Tripartite SOC Dashboard, Tamper Playground & Runtime Status
├── verify-receipt.html         # Standalone offline cryptographic receipt verifier
├── agent-network.json          # Public multi-agent network manifest
├── runtime.js                  # Browser-native ES6 runtime entrypoint (window.VeriChainRuntime)
├── crypto-engine.js            # Non-extractable ECDSA P-256 & RFC 8785 JCS engine
├── delegation-chain.js         # Monotonic attenuation validator & L1/L2 IndexedDB CRL
├── simulator.js                # Scenarios A/B/C & optional BYOK Gemini 2.5 Flash controller
├── dashboard-ui.js             # Debounced DAG visualizer & 100-entry ring-buffered audit log
├── tests.js                    # In-browser automated test suite (TC-001 through TC-005)
├── extension/
│   ├── manifest.json           # Chrome Manifest V3 security bridge configuration
│   └── content-proxy.js        # Sub-15ms fetch/DOM interception & quarantine overlay
├── assets/
│   ├── architecture.jpg        # System architecture & monotonic delegation diagram
│   └── hero-banner.jpg         # Project hero visual
├── DEMO_SCRIPT.md              # 2-minute evaluation & demo walkthrough script
└── LICENSE                     # MIT License
```

## AI Tools & Models Disclosure

- **Optional LLM Planner (BYOK)**: Google **Gemini 2.5 Flash** (via optional client-side Bring-Your-Own-Key toggle) is used strictly for natural-language planning and untrusted webpage parsing simulation.
- **Deterministic Cryptographic Enforcement**: All key generation (`extractable: false` ECDSA P-256), RFC 8785 canonicalization, monotonic scope attenuation, and L1/L2 CRL revocation checks execute deterministically in client-side W3C WebCrypto and JavaScript. The LLM has zero authority to mint keys or bypass policy bounds.
