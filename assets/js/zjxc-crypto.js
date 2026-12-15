/* Web Crypto helpers for ZJXC locality encryption/decryption. */
(function () {
  const CHECK_TEXT = 'ZJXC-LOCALITY-KEY-CHECK';
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function b64encode(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let binary = '';
    for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
    return btoa(binary);
  }

  function b64decode(str) {
    const binary = atob(str);
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
    return arr;
  }

  async function deriveKey(passphrase, keyParams) {
    const params = keyParams || {};
    const iterations = params.iterations || 200000;
    const salt = b64decode(params.salt);
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptText(key, plaintext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      enc.encode(plaintext)
    );
    return { v: 1, iv: b64encode(iv), ct: b64encode(ct) };
  }

  async function decryptText(key, encObj) {
    if (!encObj || !encObj.iv || !encObj.ct) return null;
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64decode(encObj.iv) },
      key,
      b64decode(encObj.ct)
    );
    return dec.decode(pt);
  }

  async function verifyKey(key, verifier) {
    try {
      const text = await decryptText(key, verifier);
      return text === CHECK_TEXT;
    } catch (e) {
      return false;
    }
  }

  window.ZjxcCrypto = {
    CHECK_TEXT: CHECK_TEXT,
    b64encode: b64encode,
    b64decode: b64decode,
    deriveKey: deriveKey,
    encryptText: encryptText,
    decryptText: decryptText,
    verifyKey: verifyKey
  };
})();
