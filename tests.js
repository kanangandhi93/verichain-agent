import {
  generateAgentKeyPair,
  exportPublicKeyJwk,
  canonicalizeJson,
  computeSha256,
  signPayload
} from "./crypto-engine.js";
import {
  verifyChain,
  RevocationRegistry,
  SecurityErrorCodes
} from "./delegation-chain.js";

async function makeToken(payload, keyPair) {
  const issuerPublicKey = await exportPublicKeyJwk(keyPair);
  const signature = await signPayload(keyPair.privateKey, payload);
  return { payload, signature, issuerPublicKey };
}

function renderOverlay(results) {
  let overlay = document.getElementById("verichain-test-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "verichain-test-overlay";
    overlay.style.cssText = "position:fixed;bottom:24px;right:24px;width:440px;max-width:calc(100vw - 32px);max-height:80vh;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:8px;box-shadow:0 10px 25px -5px rgba(0,0,0,0.6);font-family:system-ui,-apple-system,sans-serif;font-size:12px;z-index:999999;display:flex;flex-direction:column;overflow:hidden;";
    document.body.appendChild(overlay);
  }
  const passCount = results.filter((r) => r.passed).length;
  const failCount = results.length - passCount;
  const allPass = failCount === 0;
  overlay.innerHTML = `
    <div style="background:#1e293b;padding:12px 16px;border-bottom:1px solid #334155;display:flex;justify-content:space-between;align-items:center;">
      <div style="font-weight:600;font-size:13px;color:#f8fafc;">
        VeriChain Test Harness
        <span style="margin-left:8px;padding:2px 6px;border-radius:4px;font-size:10px;background:${allPass ? "#10b981" : "#ef4444"};color:#fff;">
          ${allPass ? "PASSED" : "FAILED"}
        </span>
      </div>
      <button id="verichain-close-btn" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:16px;">&times;</button>
    </div>
    <div style="padding:12px 16px;border-bottom:1px solid #334155;display:grid;grid-template-columns:repeat(3,1fr);text-align:center;background:#0f172a;">
      <div><div style="color:#94a3b8;font-size:10px;text-transform:uppercase;">Total</div><div style="font-size:16px;font-weight:bold;">${results.length}</div></div>
      <div><div style="color:#10b981;font-size:10px;text-transform:uppercase;">Passed</div><div style="font-size:16px;font-weight:bold;color:#10b981;">${passCount}</div></div>
      <div><div style="color:#ef4444;font-size:10px;text-transform:uppercase;">Failed</div><div style="font-size:16px;font-weight:bold;color:#ef4444;">${failCount}</div></div>
    </div>
    <div style="padding:8px 16px;overflow-y:auto;max-height:calc(80vh - 120px);">
      ${results.map((r) => `
        <div style="padding:8px 0;border-bottom:1px solid #1e293b;display:flex;flex-direction:column;gap:4px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-weight:600;color:#cbd5e1;">${r.id}</span>
            <span style="color:${r.passed ? "#34d399" : "#f87171"};font-weight:500;">${r.passed ? "PASS" : "FAIL"} (${r.durationMs.toFixed(2)}ms)</span>
          </div>
          <div style="color:#94a3b8;font-size:11px;">${r.description}</div>
          ${r.error ? `<div style="color:#fca5a5;background:rgba(239,68,68,0.1);padding:4px 6px;border-radius:4px;font-family:monospace;font-size:10px;">${r.error}</div>` : ""}
        </div>
      `).join("")}
    </div>
  `;
  const closeBtn = document.getElementById("verichain-close-btn");
  if (closeBtn) closeBtn.onclick = () => overlay.remove();
}

export async function runSelfTests() {
  console.log("[VERICHAIN] Starting Autonomous In-Browser Test Suite...");
  const results = [];
  const crl = new RevocationRegistry();
  await crl.clearAll();
  const now = Date.now();

  try {
    const rootKeys = await generateAgentKeyPair();
    const coordKeys = await generateAgentKeyPair();
    const workerKeys = await generateAgentKeyPair();

    const rootPayload = {
      tokenId: "urn:uuid:tc001-root",
      issuer: "did:key:root",
      subject: "did:key:coord",
      parentTokenHash: null,
      notBefore: now - 1000,
      notAfter: now + 60000,
      maxSubdelegationDepth: 3,
      capabilities: {
        actions: ["read:http", "search", "book"],
        allowed_domains: ["api.github.com", "api.airline.com"],
        max_spend_limit: 500
      }
    };
    const rootToken = await makeToken(rootPayload, rootKeys);
    const rootHash = await computeSha256(canonicalizeJson(rootToken.payload));

    const coordPayload = {
      tokenId: "urn:uuid:tc001-coord",
      issuer: "did:key:coord",
      subject: "did:key:worker",
      parentTokenHash: rootHash,
      notBefore: now - 500,
      notAfter: now + 45000,
      maxSubdelegationDepth: 2,
      capabilities: {
        actions: ["search", "book"],
        allowed_domains: ["api.airline.com"],
        max_spend_limit: 300
      }
    };
    const coordToken = await makeToken(coordPayload, coordKeys);
    const coordHash = await computeSha256(canonicalizeJson(coordToken.payload));

    const workerPayload = {
      tokenId: "urn:uuid:tc001-worker",
      issuer: "did:key:worker",
      subject: "did:key:leaf",
      parentTokenHash: coordHash,
      notBefore: now,
      notAfter: now + 30000,
      maxSubdelegationDepth: 1,
      capabilities: {
        actions: ["book"],
        allowed_domains: ["api.airline.com"],
        max_spend_limit: 200
      }
    };
    const workerToken = await makeToken(workerPayload, workerKeys);

    const v0 = performance.now();
    await verifyChain([rootToken, coordToken, workerToken], crl, now);
    const validationMs = performance.now() - v0;
    if (validationMs >= 15.0) {
      throw new Error(`Latency threshold exceeded: ${validationMs.toFixed(2)}ms`);
    }
    results.push({ id: "TC-001", description: "Genesis -> Coordinator -> Worker valid 3-hop chain (<15ms)", passed: true, durationMs: validationMs });
    console.log(`[TEST_PASS] TC-001: Genesis -> Coordinator -> Worker valid chain (${validationMs.toFixed(2)}ms)`);
  } catch (err) {
    results.push({ id: "TC-001", description: "Genesis -> Coordinator -> Worker valid 3-hop chain (<15ms)", passed: false, durationMs: 0, error: err.message });
    console.error(`[TEST_FAIL] TC-001: ${err.message}`);
  }

  try {
    const t0 = performance.now();
    const pKeys = await generateAgentKeyPair();
    const cKeys = await generateAgentKeyPair();
    const pToken = await makeToken({
      tokenId: "urn:uuid:tc002-parent",
      issuer: "did:key:p",
      subject: "did:key:c",
      parentTokenHash: null,
      notBefore: now - 1000,
      notAfter: now + 60000,
      maxSubdelegationDepth: 2,
      capabilities: {
        actions: ["read:http"],
        allowed_domains: ["api.github.com"],
        max_spend_limit: 50
      }
    }, pKeys);
    const pHash = await computeSha256(canonicalizeJson(pToken.payload));
    const cToken = await makeToken({
      tokenId: "urn:uuid:tc002-child",
      issuer: "did:key:c",
      subject: "did:key:w",
      parentTokenHash: pHash,
      notBefore: now - 500,
      notAfter: now + 30000,
      maxSubdelegationDepth: 1,
      capabilities: {
        actions: ["read:http", "net:http_post"],
        allowed_domains: ["api.github.com"],
        max_spend_limit: 50
      }
    }, cKeys);

    let caught = false;
    try {
      await verifyChain([pToken, cToken], crl, now);
    } catch (err) {
      if (err.code === SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE) caught = true;
      else throw err;
    }
    if (!caught) throw new Error("Privilege escalation was not rejected");
    const dt = performance.now() - t0;
    results.push({ id: "TC-002", description: "Privilege escalation tamper detection (attenuation error)", passed: true, durationMs: dt });
    console.log(`[TEST_PASS] TC-002: Privilege escalation rejected (${dt.toFixed(2)}ms)`);
  } catch (err) {
    results.push({ id: "TC-002", description: "Privilege escalation tamper detection (attenuation error)", passed: false, durationMs: 0, error: err.message });
    console.error(`[TEST_FAIL] TC-002: ${err.message}`);
  }

  try {
    const t0 = performance.now();
    const keys = await generateAgentKeyPair();
    const validToken = await makeToken({
      tokenId: "urn:uuid:tc003-tamper",
      issuer: "did:key:root",
      subject: "did:key:proc",
      parentTokenHash: null,
      notBefore: now - 1000,
      notAfter: now + 60000,
      maxSubdelegationDepth: 1,
      capabilities: {
        actions: ["purchase"],
        allowed_domains: ["api.airline.com"],
        max_spend_limit: 100
      }
    }, keys);
    const tampered = {
      ...validToken,
      payload: {
        ...validToken.payload,
        capabilities: { ...validToken.payload.capabilities, max_spend_limit: 1000 }
      }
    };
    let caught = false;
    try {
      await verifyChain([tampered], crl, now);
    } catch (err) {
      if (err.code === SecurityErrorCodes.SIGNATURE_VERIFICATION_MISMATCH) caught = true;
      else throw err;
    }
    if (!caught) throw new Error("Tampered payload was accepted");
    const dt = performance.now() - t0;
    results.push({ id: "TC-003", description: "Payload signature tampering detection", passed: true, durationMs: dt });
    console.log(`[TEST_PASS] TC-003: Tampered payload signature rejected (${dt.toFixed(2)}ms)`);
  } catch (err) {
    results.push({ id: "TC-003", description: "Payload signature tampering detection", passed: false, durationMs: 0, error: err.message });
    console.error(`[TEST_FAIL] TC-003: ${err.message}`);
  }

  try {
    const t0 = performance.now();
    const rKeys = await generateAgentKeyPair();
    const wKeys = await generateAgentKeyPair();
    const revokedId = "urn:uuid:tc004-revoked";
    const rToken = await makeToken({
      tokenId: revokedId,
      issuer: "did:key:root",
      subject: "did:key:worker",
      parentTokenHash: null,
      notBefore: now - 1000,
      notAfter: now + 60000,
      maxSubdelegationDepth: 2,
      capabilities: { actions: ["execute"], allowed_domains: ["api.github.com"], max_spend_limit: 100 }
    }, rKeys);
    const rHash = await computeSha256(canonicalizeJson(rToken.payload));
    const wToken = await makeToken({
      tokenId: "urn:uuid:tc004-worker",
      issuer: "did:key:worker",
      subject: "did:key:leaf",
      parentTokenHash: rHash,
      notBefore: now - 500,
      notAfter: now + 30000,
      maxSubdelegationDepth: 1,
      capabilities: { actions: ["execute"], allowed_domains: ["api.github.com"], max_spend_limit: 50 }
    }, wKeys);

    await crl.revoke(revokedId, "TC-004_KILL_SWITCH");
    let caught = false;
    try {
      await verifyChain([rToken, wToken], crl, now);
    } catch (err) {
      if (err.code === SecurityErrorCodes.CHAIN_REVOKED_BY_OPERATOR) caught = true;
      else throw err;
    }
    if (!caught) throw new Error("Revoked token chain was accepted");
    const dt = performance.now() - t0;
    results.push({ id: "TC-004", description: "Mid-flight revocation kill-switch enforcement", passed: true, durationMs: dt });
    console.log(`[TEST_PASS] TC-004: Revoked token chain rejected (${dt.toFixed(2)}ms)`);
  } catch (err) {
    results.push({ id: "TC-004", description: "Mid-flight revocation kill-switch enforcement", passed: false, durationMs: 0, error: err.message });
    console.error(`[TEST_FAIL] TC-004: ${err.message}`);
  }

  try {
    const t0 = performance.now();
    const objA = { z: 1, a: { y: "hello", x: [3, 2, 1] }, m: true };
    const objB = JSON.parse('{\n  "m": true,\n  "a": {\n    "x": [3, 2, 1],\n    "y": "hello"\n  },\n  "z": 1\n}');
    const hashA = await computeSha256(canonicalizeJson(objA));
    const hashB = await computeSha256(canonicalizeJson(objB));
    if (hashA !== hashB) throw new Error(`Hash mismatch: ${hashA} !== ${hashB}`);
    const dt = performance.now() - t0;
    results.push({ id: "TC-005", description: "RFC 8785 canonicalization determinism (identical SHA-256)", passed: true, durationMs: dt });
    console.log(`[TEST_PASS] TC-005: RFC 8785 determinism verified (${dt.toFixed(2)}ms)`);
  } catch (err) {
    results.push({ id: "TC-005", description: "RFC 8785 canonicalization determinism (identical SHA-256)", passed: false, durationMs: 0, error: err.message });
    console.error(`[TEST_FAIL] TC-005: ${err.message}`);
  }

  const summary = {
    timestamp: new Date().toISOString(),
    total: results.length,
    passed: results.filter((r) => r.passed).length,
    failed: results.filter((r) => !r.passed).length,
    details: results
  };
  console.log("[VERICHAIN_SUITE_COMPLETE]", JSON.stringify(summary));
  if (typeof document !== "undefined") renderOverlay(results);
  return summary;
}

window.VeriChainTests = { runSelfTests };

if (typeof window !== "undefined") {
  const params = new URLSearchParams(window.location.search);
  if (params.get("test") === "true") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => runSelfTests());
    } else {
      runSelfTests();
    }
  }
}
