import { computeSha256, canonicalizeJson, verifySignature } from "./crypto-engine.js";

export class SecurityAttenuationException extends Error {
  constructor(code, message) {
    super(`[${code}] ${message}`);
    this.name = "SecurityAttenuationException";
    this.code = code;
  }
}

export const SecurityErrorCodes = Object.freeze({
  ATTENUATION_VIOLATION_EXPANDED_SCOPE: "ATTENUATION_VIOLATION_EXPANDED_SCOPE",
  SECURITY_TOKEN_EXPIRED: "SECURITY_TOKEN_EXPIRED",
  SIGNATURE_VERIFICATION_MISMATCH: "SIGNATURE_VERIFICATION_MISMATCH",
  CHAIN_REVOKED_BY_OPERATOR: "CHAIN_REVOKED_BY_OPERATOR",
  BROKEN_PARENT_HASH: "BROKEN_PARENT_HASH",
  DEPTH_EXCEEDED: "DEPTH_EXCEEDED"
});

export class RevocationRegistry {
  constructor() {
    this.l1MemoryCache = new Set();
    this.dbPromise = this.initDb();
  }

  async initDb() {
    if (typeof indexedDB === "undefined") return null;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("VeriChainSecurity", 1);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("revoked_tokens")) {
          db.createObjectStore("revoked_tokens", { keyPath: "tokenId" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("revoked_tokens", "readonly");
        const query = tx.objectStore("revoked_tokens").getAllKeys();
        query.onsuccess = () => {
          (query.result || []).forEach((k) => this.l1MemoryCache.add(k));
          resolve(db);
        };
        query.onerror = () => resolve(db);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async revoke(tokenId, reason = "REVOKED_BY_OPERATOR") {
    this.l1MemoryCache.add(tokenId);
    const db = await this.dbPromise;
    if (!db) return;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("revoked_tokens", "readwrite");
      const store = tx.objectStore("revoked_tokens");
      store.put({ tokenId, revokedAt: Date.now(), reason });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async isRevoked(tokenId) {
    if (this.l1MemoryCache.has(tokenId)) {
      return true;
    }
    await this.dbPromise;
    return this.l1MemoryCache.has(tokenId);
  }

  async clearAll() {
    this.l1MemoryCache.clear();
    const db = await this.dbPromise;
    if (!db) return;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("revoked_tokens", "readwrite");
      tx.objectStore("revoked_tokens").clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export function validateAttenuation(parent, child) {
  const pClaims = parent.payload;
  const cClaims = child.payload;

  const parentActions = new Set(pClaims.capabilities.actions);
  for (const action of cClaims.capabilities.actions) {
    if (!parentActions.has(action)) {
      throw new SecurityAttenuationException(
        SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
        `Child expands unpermitted action: ${action}`
      );
    }
  }

  const parentDomains = new Set(pClaims.capabilities.allowed_domains);
  for (const domain of cClaims.capabilities.allowed_domains) {
    if (!parentDomains.has(domain)) {
      throw new SecurityAttenuationException(
        SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
        `Child expands unauthorized domain target: ${domain}`
      );
    }
  }

  if (cClaims.capabilities.max_spend_limit > pClaims.capabilities.max_spend_limit) {
    throw new SecurityAttenuationException(
      SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
      `Child spend limit ($${cClaims.capabilities.max_spend_limit}) exceeds parent limit ($${pClaims.capabilities.max_spend_limit})`
    );
  }

  if (cClaims.notBefore < pClaims.notBefore) {
    throw new SecurityAttenuationException(
      SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
      "Child valid before parent validity begins (notBefore violation)"
    );
  }
  if (cClaims.notAfter > pClaims.notAfter) {
    throw new SecurityAttenuationException(
      SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
      "Child validity outlasts parent expiry (notAfter violation)"
    );
  }

  if (pClaims.maxSubdelegationDepth !== undefined) {
    if (pClaims.maxSubdelegationDepth <= 0) {
      throw new SecurityAttenuationException(
        SecurityErrorCodes.DEPTH_EXCEEDED,
        "Parent explicitly prohibits further subdelegation"
      );
    }
    if (cClaims.maxSubdelegationDepth >= pClaims.maxSubdelegationDepth) {
      throw new SecurityAttenuationException(
        SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
        "Child maxSubdelegationDepth must strictly decrement parent depth"
      );
    }
  }
}

export async function verifyChain(chainArray, crl, currentTimeMs = Date.now()) {
  if (!Array.isArray(chainArray) || chainArray.length === 0) {
    throw new SecurityAttenuationException(
      SecurityErrorCodes.ATTENUATION_VIOLATION_EXPANDED_SCOPE,
      "Delegation chain is null or empty"
    );
  }

  for (let i = 0; i < chainArray.length; i++) {
    const node = chainArray[i];
    const claims = node.payload;

    if (currentTimeMs < claims.notBefore || currentTimeMs > claims.notAfter) {
      throw new SecurityAttenuationException(
        SecurityErrorCodes.SECURITY_TOKEN_EXPIRED,
        `Token index ${i} [${claims.tokenId}] is expired or invalid for current timestamp.`
      );
    }

    if (crl) {
      const isRevoked = await crl.isRevoked(claims.tokenId);
      if (isRevoked) {
        throw new SecurityAttenuationException(
          SecurityErrorCodes.CHAIN_REVOKED_BY_OPERATOR,
          `Token index ${i} [${claims.tokenId}] has been explicitly revoked.`
        );
      }
    }

    const isSigValid = await verifySignature(node.issuerPublicKey, claims, node.signature);
    if (!isSigValid) {
      throw new SecurityAttenuationException(
        SecurityErrorCodes.SIGNATURE_VERIFICATION_MISMATCH,
        `Signature check failed on delegation token index ${i} [${claims.tokenId}].`
      );
    }

    if (i > 0) {
      const parentNode = chainArray[i - 1];
      const expectedParentHash = await computeSha256(canonicalizeJson(parentNode.payload));
      if (claims.parentTokenHash !== expectedParentHash) {
        throw new SecurityAttenuationException(
          SecurityErrorCodes.BROKEN_PARENT_HASH,
          `Broken parent hash pointer at chain index ${i}. Expected: ${expectedParentHash}`
        );
      }
      validateAttenuation(parentNode, node);
    }
  }
  return true;
}
