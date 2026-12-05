(() => {
  let activeJwdtToken = null;
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["ACTIVE_VERICHAIN_JWDT"], (res) => {
      if (res.ACTIVE_VERICHAIN_JWDT) {
        activeJwdtToken = res.ACTIVE_VERICHAIN_JWDT;
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.ACTIVE_VERICHAIN_JWDT) {
        activeJwdtToken = changes.ACTIVE_VERICHAIN_JWDT.newValue;
      }
    });
  }

  function evaluateActionPolicy(destinationUrl, actionType) {
    const startTime = performance.now();
    if (!activeJwdtToken) {
      return { permitted: false, reason: "NO_ACTIVE_VERICHAIN_TOKEN_ATTACHED" };
    }
    const { notBefore, notAfter, capabilities } = activeJwdtToken;
    const now = Date.now();
    if (now < notBefore || now > notAfter) {
      return { permitted: false, reason: "SECURITY_TOKEN_EXPIRED_OR_PREMATURE" };
    }
    if (!capabilities.actions.includes(actionType)) {
      return { permitted: false, reason: `UNAUTHORIZED_ACTION_${actionType}` };
    }
    let parsed;
    try {
      parsed = new URL(destinationUrl, window.location.href);
    } catch (_) {
      return { permitted: false, reason: "MALFORMED_DESTINATION_URI" };
    }
    const isDomainAllowed = capabilities.allowed_domains.some((pattern) => {
      if (pattern === "*") return true;
      if (pattern.startsWith("*.")) {
        const baseDomain = pattern.slice(2);
        return parsed.hostname === baseDomain || parsed.hostname.endsWith("." + baseDomain);
      }
      return parsed.hostname === pattern;
    });
    if (!isDomainAllowed) {
      return { permitted: false, reason: `DESTINATION_DOMAIN_DENIED_${parsed.hostname}` };
    }
    const executionDuration = performance.now() - startTime;
    if (executionDuration > 15) {
      console.warn(`[VeriChain] Token attenuation check latency threshold exceeded: ${executionDuration.toFixed(2)}ms`);
    }
    return { permitted: true };
  }

  function triggerQuarantineBanner(violationReason, targetResource) {
    const existing = document.getElementById("verichain-isolation-banner");
    if (existing) return;
    const overlay = document.createElement("div");
    overlay.id = "verichain-isolation-banner";
    overlay.style.cssText = "position:fixed!important;top:0!important;left:0!important;width:100vw!important;height:100vh!important;background:rgba(15,23,42,0.92)!important;z-index:2147483647!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif!important;color:#FFF!important;box-sizing:border-box!important;padding:32px!important;";
    const card = document.createElement("div");
    card.style.cssText = "background:#7F1D1D!important;border:2px solid #EF4444!important;border-radius:8px!important;padding:24px 32px!important;max-width:680px!important;box-shadow:0 25px 50px -12px rgba(0,0,0,0.5)!important;text-align:left!important;";
    card.innerHTML = `
      <div style="display:flex;align-items:center;margin-bottom:16px;">
        <h2 style="margin:0;font-size:18px;font-weight:700;color:#FEF2F2;">VERICHAIN SECURITY POLICY EXCLUSION ENFORCED</h2>
      </div>
      <p style="margin:0 0 12px 0;font-size:13px;line-height:1.5;color:#FCA5A5;">
        An outbound request, script execution, or data serialization event has been quarantined. The runtime delegation token lacks monotonic permissions for this scope.
      </p>
      <div style="background:#450A0A;padding:12px;border-radius:4px;font-family:monospace;font-size:12px;line-height:1.4;word-break:break-all;">
        <div><strong>VIOLATION_CODE:</strong> ${violationReason}</div>
        <div style="margin-top:4px;"><strong>INTERCEPTED_TARGET:</strong> ${targetResource}</div>
      </div>
    `;
    overlay.appendChild(card);
    (document.body || document.documentElement).appendChild(overlay);
    console.error(`[VeriChain] Execution Blocked: ${violationReason} -> ${targetResource}`);
  }

  const nativeFetch = window.fetch;
  window.fetch = async function (input) {
    const url = typeof input === "string" ? input : (input instanceof Request ? input.url : String(input));
    const evaluation = evaluateActionPolicy(url, "fetch");
    if (!evaluation.permitted) {
      triggerQuarantineBanner(evaluation.reason, url);
      return Promise.reject(new DOMException(`Blocked by VeriChain Sentinel: ${evaluation.reason}`, "SecurityError"));
    }
    return nativeFetch.apply(this, arguments);
  };

  document.addEventListener("submit", (e) => {
    const form = e.target;
    const destination = form.action || window.location.href;
    const evaluation = evaluateActionPolicy(destination, "form_submit");
    if (!evaluation.permitted) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      triggerQuarantineBanner(evaluation.reason, destination);
    }
  }, true);

  document.addEventListener("click", (e) => {
    const anchor = e.target.closest("a");
    if (anchor && anchor.href) {
      const evaluation = evaluateActionPolicy(anchor.href, "navigation");
      if (!evaluation.permitted) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        triggerQuarantineBanner(evaluation.reason, anchor.href);
      }
    }
  }, true);
})();
