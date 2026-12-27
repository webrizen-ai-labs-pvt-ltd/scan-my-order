/**
 * The signed papers of Scan My Order OS, shared by our server (signs) and the restaurant PC (checks).
 *
 *  - From us: licences and update notices, signed twice: ML-DSA-65, which a quantum computer can't
 *    forge, and Ed25519. Both must be right.
 *  - From a PC: requests, signed with the key that never leaves that PC.
 *
 * `kind` is part of what is signed, so one paper can never be passed off as another.
 */
const { createHash, createPrivateKey, createPublicKey, sign, verify, randomUUID } = require("node:crypto");

const message = (kind, body) => Buffer.concat([Buffer.from(`SMO-${kind}-V1\0`), body]);

/** @param {{ pq: string, ed: string }} keys PKCS8 private keys, base64 */
function signPaper(kind, content, keys) {
  const body = Buffer.from(JSON.stringify(content));
  const key = (text) => createPrivateKey({ key: Buffer.from(text, "base64"), format: "der", type: "pkcs8" });
  const part = message(kind, body);
  return [body, sign(null, part, key(keys.pq)), sign(null, part, key(keys.ed))].map((b) => b.toString("base64url")).join(".");
}

/** @returns the content, or null when the paper is not ours. Never throws. */
function openPaper(kind, paper, keys) {
  try {
    const parts = String(paper).trim().split(".");
    if (parts.length !== 3) return null;
    const [body, pq, ed] = parts.map((p) => Buffer.from(p, "base64url"));
    const key = (text) => createPublicKey({ key: Buffer.from(text, "base64"), format: "der", type: "spki" });
    const part = message(kind, body);
    if (!verify(null, part, key(keys.pq), pq) || !verify(null, part, key(keys.ed), ed)) return null;
    return JSON.parse(body);
  } catch { return null; }
}

/** A PC's request. `signer(bytes)` answers a P-256 signature over SHA-256 (64 bytes, r then s). */
async function signRequest(content, signer) {
  const body = Buffer.from(JSON.stringify({ ...content, id: randomUUID(), at: new Date().toISOString() }));
  return `${body.toString("base64url")}.${Buffer.from(await signer(message("REQUEST", body))).toString("base64url")}`;
}
/** Reads who a request claims to be from, before anything is proven */
function peekRequest(text) {
  try { return JSON.parse(Buffer.from(String(text).trim().split(".")[0], "base64url")); } catch { return null; }
}
function openRequest(text, publicKey) {
  try {
    const [body, signature] = String(text).trim().split(".").map((p) => Buffer.from(p, "base64url"));
    const key = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails.namedCurve !== "prime256v1") return null;
    return verify("sha256", message("REQUEST", body), { key, dsaEncoding: "ieee-p1363" }, signature) ? JSON.parse(body) : null;
  } catch { return null; }
}
const keyId = (publicKey) => createHash("sha256").update(Buffer.from(publicKey, "base64")).digest("hex");

module.exports = { signPaper, openPaper, signRequest, peekRequest, openRequest, keyId };
