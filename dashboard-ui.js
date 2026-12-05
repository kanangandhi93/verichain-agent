import {
  simState,
  signRootIntent,
  runScenarioA,
  runScenarioB,
  runScenarioC,
  triggerKillSwitch,
  replayTamperedPayload,
  exportAuditReceipt
} from "./simulator.js";

const DEFAULT_DOMAINS = ["api.github.com", "api.airline.com"];
const ALL_ACTIONS = ["read:http", "write:local_fs", "net:http_get", "net:http_post", "exec:sub_process"];
const activeDomains = new Set(DEFAULT_DOMAINS);
const activeActions = new Set(["read:http", "net:http_get", "write:local_fs"]);

let dagRafPending = false;

function getComposerConfig() {
  return {
    intentText: document.getElementById("intent-input").value.trim() || "Default root intent",
    domains: Array.from(activeDomains),
    actions: Array.from(activeActions),
    maxSpend: Number(document.getElementById("spend-slider").value),
    ttlSeconds: Number(document.getElementById("ttl-slider").value)
  };
}

function renderDomainTags() {
  const container = document.getElementById("domain-tags");
  container.innerHTML = "";
  activeDomains.forEach((domain) => {
    const chip = document.createElement("span");
    chip.className = "inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-[11px] font-mono text-emerald-300";
    chip.innerHTML = `${domain} <button data-domain="${domain}" class="text-gray-400 hover:text-rose-400">&times;</button>`;
    chip.querySelector("button").onclick = () => {
      activeDomains.delete(domain);
      renderDomainTags();
    };
    container.appendChild(chip);
  });
}

function renderPermMatrix() {
  const container = document.getElementById("perm-matrix");
  container.innerHTML = "";
  ALL_ACTIONS.forEach((act) => {
    const enabled = activeActions.has(act);
    const btn = document.createElement("button");
    btn.className = `px-2 py-1 rounded text-[11px] font-mono border transition ${
      enabled
        ? "bg-emerald-950/70 border-emerald-600 text-emerald-300"
        : "bg-[#1F2937] border-gray-700 text-gray-400"
    }`;
    btn.textContent = act;
    btn.onclick = () => {
      if (activeActions.has(act)) activeActions.delete(act);
      else activeActions.add(act);
      renderPermMatrix();
    };
    container.appendChild(btn);
  });
}

function appendLogEntry(entry) {
  const logEl = document.getElementById("audit-log");
  while (logEl.children.length >= 100) {
    logEl.removeChild(logEl.firstElementChild);
  }
  const color = entry.level === "ALERT" ? "text-rose-400" : entry.level === "WARN" ? "text-amber-300" : "text-emerald-300";
  const row = document.createElement("div");
  row.className = "leading-snug break-words";
  row.innerHTML = `<span class="text-gray-500">[${entry.ts}]</span> <span class="${color} font-semibold">[${entry.level}]</span> <span class="text-gray-200">${entry.message}</span>`;
  logEl.appendChild(row);
  logEl.scrollTop = logEl.scrollHeight;
}

function renderDag() {
  if (dagRafPending) return;
  dagRafPending = true;
  requestAnimationFrame(() => {
    dagRafPending = false;
    const state = simState;
    const canvas = document.getElementById("dag-canvas");
    const chain = state.activeChain || [];
    if (chain.length === 0) {
      canvas.innerHTML = `<div class="text-xs text-gray-500 font-mono">Click "Sign Root Intent" or select Scenario A / B / C to materialize the delegation DAG.</div>`;
      return;
    }
    const labels = ["Human Root", "Orchestrator Agent", "Worker Sub-Agent"];
    const nodesHtml = chain.map((tok, idx) => {
      const st = state.nodeStatuses[idx] || "VERIFIED";
      const border = st === "BLOCKED" || st === "REVOKED" ? "border-[#EF4444] bg-rose-950/30" : idx === 2 ? "border-[#F59E0B] bg-amber-950/20" : "border-[#10B981] bg-emerald-950/20";
      const badge = st === "BLOCKED" ? "BLOCKED" : st === "REVOKED" ? "TOMBSTONE_RECEIVED" : "VALID_CHAIN";
      const badgeColor = st === "BLOCKED" || st === "REVOKED" ? "bg-rose-900 text-rose-200" : "bg-emerald-900 text-emerald-200";
      const caps = tok.payload.capabilities;
      return `
        <div data-node-idx="${idx}" class="dag-node cursor-pointer w-full max-w-md rounded-lg border-2 ${border} p-2.5 transition ${state.revoked ? "opacity-50" : ""}">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-white">${labels[idx] || `Agent Hop ${idx}`}</span>
            <span class="text-[10px] font-mono px-1.5 py-0.5 rounded ${badgeColor}">${badge}</span>
          </div>
          <div class="mt-1 text-[10px] font-mono text-gray-300 truncate">id: ${tok.payload.tokenId}</div>
          <div class="mt-1 text-[10px] font-mono text-gray-400">actions: [${caps.actions.join(", ")}] | cap: $${caps.max_spend_limit}</div>
        </div>
        ${idx < chain.length - 1 ? `<div class="h-5 w-0.5 ${state.nodeStatuses[idx + 1] === "BLOCKED" ? "bg-[#EF4444]" : "bg-[#10B981]"}"></div>` : ""}
      `;
    }).join("");
    canvas.innerHTML = `<div class="w-full flex flex-col items-center">${nodesHtml}</div>`;
    canvas.querySelectorAll(".dag-node").forEach((el) => {
      el.onclick = () => showScopeDiff(Number(el.dataset.nodeIdx));
    });
    if (chain.length > 1) showScopeDiff(chain.length - 1);
  });
}

function showScopeDiff(idx) {
  const el = document.getElementById("scope-diff-content");
  const chain = simState.activeChain;
  if (!chain[idx]) return;
  if (idx === 0) {
    const c = chain[0].payload.capabilities;
    el.innerHTML = `<span class="text-emerald-300">+ Root Scope:</span> [${c.actions.join(", ")}] | domains: [${c.allowed_domains.join(", ")}] | $${c.max_spend_limit}`;
    return;
  }
  const p = chain[idx - 1].payload.capabilities;
  const c = chain[idx].payload.capabilities;
  const stripped = p.actions.filter((a) => !c.actions.includes(a));
  const added = c.actions.filter((a) => !p.actions.includes(a));
  el.innerHTML = `
    <div class="text-emerald-300">+ Retained: [${c.actions.join(", ")}] ($${c.max_spend_limit})</div>
    ${stripped.length ? `<div class="text-amber-300">- Attenuated: [${stripped.join(", ")}]</div>` : ""}
    ${added.length ? `<div class="text-rose-400">! Escalation Breach: [${added.join(", ")}]</div>` : ""}
  `;
}

function updateHeaderAndSandbox(detail) {
  const pillText = document.getElementById("root-key-text");
  if (detail.rootPubJwk?.x) {
    pillText.textContent = `0x${detail.rootPubJwk.x.slice(0, 8)}...${detail.rootPubJwk.x.slice(-4)}`;
  }
  document.getElementById("latency-badge").textContent = `${(detail.lastLatencyMs || 0).toFixed(2)}ms`;

  const statusBadge = document.getElementById("header-status-badge");
  const statusDot = document.getElementById("header-status-dot");
  if (detail.revoked) {
    statusBadge.textContent = "CHAIN TERMINATED";
    statusBadge.className = "text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800";
    statusDot.className = "inline-block w-2.5 h-2.5 rounded-full bg-[#EF4444]";
  } else {
    statusBadge.textContent = "ENFORCING";
    statusBadge.className = "text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950 text-[#10B981] border border-emerald-800";
    statusDot.className = "inline-block w-2.5 h-2.5 rounded-full bg-[#10B981] animate-pulse";
  }

  const editor = document.getElementById("proof-json-editor");
  if (detail.activeChain?.length) {
    editor.value = JSON.stringify(detail.activeChain, null, 2);
  }

  const sandboxPill = document.getElementById("sandbox-status-pill");
  const viewport = document.getElementById("sandbox-viewport");
  const existingBanner = document.getElementById("sandbox-quarantine-banner");
  if (existingBanner) existingBanner.remove();

  if (detail.quarantine) {
    sandboxPill.textContent = "QUARANTINED";
    sandboxPill.className = "text-[10px] font-mono px-2 py-0.5 rounded bg-rose-900 text-rose-200";
    const banner = document.createElement("div");
    banner.id = "sandbox-quarantine-banner";
    banner.className = "mt-2 rounded bg-rose-950/90 border border-[#EF4444] p-2.5 text-[11px] font-mono text-rose-200";
    banner.innerHTML = `<div class="font-bold text-rose-300">BLOCKED: ${detail.quarantine.code}</div><div>Target: ${detail.quarantine.target}</div>`;
    viewport.appendChild(banner);
  } else if (detail.scenario === "SCENARIO_A") {
    sandboxPill.textContent = "VERIFIED";
    sandboxPill.className = "text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-900 text-emerald-200";
  }
}

function initDashboard() {
  renderDomainTags();
  renderPermMatrix();
  renderDag(simState);

  document.getElementById("btn-add-domain").onclick = () => {
    const input = document.getElementById("domain-add-input");
    const val = input.value.trim();
    if (val) {
      activeDomains.add(val);
      input.value = "";
      renderDomainTags();
    }
  };

  const ttlSlider = document.getElementById("ttl-slider");
  ttlSlider.oninput = () => {
    document.getElementById("ttl-value-label").textContent = `${ttlSlider.value}s`;
  };

  const spendSlider = document.getElementById("spend-slider");
  spendSlider.oninput = () => {
    document.getElementById("spend-value-label").textContent = `$${spendSlider.value}`;
  };

  document.getElementById("btn-sign-intent").onclick = () => signRootIntent(getComposerConfig());
  document.getElementById("btn-scenario-a").onclick = () => runScenarioA(getComposerConfig());
  document.getElementById("btn-scenario-b").onclick = () => runScenarioB(getComposerConfig());
  document.getElementById("btn-scenario-c").onclick = () => runScenarioC(getComposerConfig());
  document.getElementById("btn-kill-switch").onclick = () => triggerKillSwitch();
  document.getElementById("btn-run-tests").onclick = () => window.VeriChainTests?.runSelfTests();

  document.getElementById("root-key-pill").onclick = () => {
    if (simState.rootPubJwk && navigator.clipboard) {
      navigator.clipboard.writeText(JSON.stringify(simState.rootPubJwk));
      appendLogEntry({ ts: "LOCAL", level: "INFO", message: "Copied Root Public Key JWK to clipboard." });
    }
  };

  const modal = document.getElementById("byok-modal");
  document.getElementById("btn-byok-modal").onclick = () => modal.classList.remove("hidden");
  document.getElementById("btn-close-byok").onclick = () => modal.classList.add("hidden");
  document.getElementById("btn-save-byok").onclick = () => {
    simState.byokKey = document.getElementById("byok-key-input").value.trim();
    modal.classList.add("hidden");
    appendLogEntry({ ts: "LOCAL", level: "INFO", message: "BYOK Gemini 2.5 Flash key updated in session memory." });
  };

  document.getElementById("toggle-live-ai").onchange = (e) => {
    simState.liveAiEnabled = e.target.checked;
    appendLogEntry({ ts: "LOCAL", level: "INFO", message: `Execution Mode: ${simState.liveAiEnabled ? "BYOK Live AI" : "Zero-API Deterministic"}` });
  };

  document.getElementById("btn-replay-tamper").onclick = async () => {
    const banner = document.getElementById("tamper-result-banner");
    const res = await replayTamperedPayload(document.getElementById("proof-json-editor").value);
    banner.classList.remove("hidden");
    if (res.valid) {
      banner.className = "text-[11px] font-mono p-2 rounded bg-emerald-950 border border-emerald-700 text-emerald-300";
      banner.textContent = `VALID (${res.latencyMs.toFixed(2)}ms)`;
    } else {
      banner.className = "text-[11px] font-mono p-2 rounded bg-rose-950 border border-rose-700 text-rose-300";
      banner.textContent = `REJECTED [${res.code}]: ${res.message}`;
    }
  };

  document.getElementById("btn-export-audit").onclick = async () => {
    const receipt = await exportAuditReceipt();
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `verichain-audit-receipt-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  window.addEventListener("verichain:log", (e) => appendLogEntry(e.detail));
  window.addEventListener("verichain:state", (e) => {
    renderDag(e.detail);
    updateHeaderAndSandbox(e.detail);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDashboard);
} else {
  initDashboard();
}
