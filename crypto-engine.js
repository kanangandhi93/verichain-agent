const textEncoder = new TextEncoder();

export async function generateAgentKeyPair() {
  return await window.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"]
  );
}

export async function exportPublicKeyJwk(keyPair) {
  return await window.crypto.subtle.exportKey("jwk", keyPair.publicKey);
}

export function canonicalizeJson(val) {
  if (val === null || typeof val !== "object") {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return `[${val.map((elem) => canonicalizeJson(elem)).join(",")}]`;
  }
  const sortedKeys = Object.keys(val).sort();
  const pairs = sortedKeys
    .filter((k) => val[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalizeJson(val[k])}`);
  return `{${pairs.join(",")}}`;
}

export function arrayBufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToArrayBuffer(base64Url) {
  let base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function computeSha256(str) {
  const data = textEncoder.encode(str);
  const hashBuf = await window.crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuf));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signPayload(privateKey, payloadObj) {
  const canonical = canonicalizeJson(payloadObj);
  const data = textEncoder.encode(canonical);
  const signature = await window.crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    privateKey,
    data
  );
  return arrayBufferToBase64Url(signature);
}

export async function verifySignature(publicKey, payloadObj, signatureBase64Url) {
  let cryptoKey = publicKey;
  if (!(publicKey instanceof CryptoKey)) {
    cryptoKey = await window.crypto.subtle.importKey(
      "jwk",
      publicKey,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
  }
  const canonical = canonicalizeJson(payloadObj);
  const data = textEncoder.encode(canonical);
  const signatureBuffer = base64UrlToArrayBuffer(signatureBase64Url);
  return await window.crypto.subtle.verify(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    cryptoKey,
    signatureBuffer,
    data
  );
}
