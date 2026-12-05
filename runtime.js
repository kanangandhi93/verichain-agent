import {
  generateAgentKeyPair,
  exportPublicKeyJwk,
  canonicalizeJson,
  computeSha256,
  signPayload
} from "./crypto-engine.js";
import { verifyChain, RevocationRegistry } from "./delegation-chain.js";

const runtimeState = {
  booted: false,
  manifest: null,
  crl: null,
  agents: {},
  tokens: {}
};

function updateStatusBadge(ok, label) {
  if (typeof document === "undefined") return;
  const el = document.getElementById("manifest-runtime-status");
  if (!el) return;
  el.textContent = label;
  el.className = ok
    ? "text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-800"
    : "text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-800";
}

async function mintAgentToken(agentId, spec, parentToken, signerKeys) {
  const now = Date.now();
  const parentHash = parentToken
    ? await computeSha256(canonicalizeJson(parentToken.payload))
    : null;
  const payload = {
    tokenId: `urn:uuid:${agentId}-${now}`,
    issuer: parentToken ? parentToken.payload.subject : spec.id,
    subject: spec.id,
    parentTokenHash: parentHash,
    notBefore: parentToken ? Math.max(now - 500, parentToken.payload.notBefore) : now - 1000,
    notAfter: parentToken ? parentToken.payload.notAfter - 5000 : now + 300000,
    maxSubdelegationDepth: spec.max_subdelegation_depth,
    capabilities: { ...spec.capabilities }
  };
  const issuerPublicKey = await exportPublicKeyJwk(signerKeys);
  const signature = await signPayload(signerKeys.privateKey, payload);
  return { payload, signature, issuerPublicKey };
}

export async function bootAgentNetwork(manifestUrl = "./agent-network.json") {
  const res = await fetch(manifestUrl);
  if (!res.ok) throw new Error(`Failed to load ${manifestUrl}: HTTP ${res.status}`);
  const manifest = await res.json();

  const crl = new RevocationRegistry();
  const rootSpec = manifest.agents.root_orchestrator;
  const readerSpec = manifest.agents.web_reader_subagent;
  const procSpec = manifest.agents.procurement_subagent;

  const [rootKeys, readerKeys, procKeys] = await Promise.all([
    generateAgentKeyPair(),
    generateAgentKeyPair(),
    generateAgentKeyPair()
  ]);

  const rootToken = await mintAgentToken("root_orchestrator", rootSpec, null, rootKeys);
  const readerToken = await mintAgentToken("web_reader_subagent", readerSpec, rootToken, readerKeys);
  const procToken = await mintAgentToken("procurement_subagent", procSpec, rootToken, procKeys);

  await verifyChain([rootToken, readerToken], crl);
  await verifyChain([rootToken, procToken], crl);

  runtimeState.booted = true;
  runtimeState.manifest = manifest;
  runtimeState.crl = crl;
  runtimeState.agents = {
    root_orchestrator: { spec: rootSpec, keys: rootKeys, publicKeyJwk: rootToken.issuerPublicKey },
    web_reader_subagent: { spec: readerSpec, keys: readerKeys, publicKeyJwk: readerToken.issuerPublicKey },
    procurement_subagent: { spec: procSpec, keys: procKeys, publicKeyJwk: procToken.issuerPublicKey }
  };
  runtimeState.tokens = {
    root_orchestrator: rootToken,
    web_reader_subagent: readerToken,
    procurement_subagent: procToken
  };

  updateStatusBadge(true, "Manifest & Runtime: agent-network.json + runtime.js READY");
  return {
    status: "READY",
    networkId: manifest.network_id,
    agents: Object.keys(runtimeState.agents)
  };
}

export async function dispatchDelegatedTask(task = {}) {
  if (!runtimeState.booted) {
    await bootAgentNetwork();
  }
  const agentName = task.agent || "web_reader_subagent";
  const agentEntry = runtimeState.agents[agentName];
  const parentToken = runtimeState.tokens[agentName];
  if (!agentEntry || !parentToken) {
    return { authorized: false, code: "UNKNOWN_AGENT", reason: `Agent '${agentName}' not found` };
  }

  const now = Date.now();
  const parentHash = await computeSha256(canonicalizeJson(parentToken.payload));
  const taskPayload = {
    tokenId: `urn:uuid:task-${agentName}-${now}`,
    issuer: parentToken.payload.subject,
    subject: `did:key:task-${now}`,
    parentTokenHash: parentHash,
    notBefore: now - 500,
    notAfter: now + 60000,
    maxSubdelegationDepth: Math.max(0, (parentToken.payload.maxSubdelegationDepth || 1) - 1),
    capabilities: {
      actions: task.action ? [task.action] : [...parentToken.payload.capabilities.actions],
      allowed_domains: task.domain ? [task.domain] : [...parentToken.payload.capabilities.allowed_domains],
      max_spend_limit: task.amount !== undefined ? task.amount : parentToken.payload.capabilities.max_spend_limit
    }
  };
  const taskToken = {
    payload: taskPayload,
    signature: await signPayload(agentEntry.keys.privateKey, taskPayload),
    issuerPublicKey: agentEntry.publicKeyJwk
  };

  const chain = [runtimeState.tokens.root_orchestrator, parentToken, taskToken];
  const t0 = performance.now();
  try {
    await verifyChain(chain, runtimeState.crl);
    return { authorized: true, latencyMs: performance.now() - t0, chain };
  } catch (err) {
    return { authorized: false, code: err.code || "POLICY_VIOLATION", reason: err.message, latencyMs: performance.now() - t0 };
  }
}

window.VeriChainRuntime = {
  bootAgentNetwork,
  dispatchDelegatedTask,
  getState: () => ({
    booted: runtimeState.booted,
    networkId: runtimeState.manifest?.network_id || null,
    agents: Object.keys(runtimeState.agents)
  })
};

if (typeof document !== "undefined") {
  const init = () => {
    bootAgentNetwork("./agent-network.json").catch((err) => {
      updateStatusBadge(false, `Manifest & Runtime: ERROR (${err.message})`);
      console.error("[VeriChainRuntime] Boot failed:", err);
    });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}
