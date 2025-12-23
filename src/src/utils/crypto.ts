const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach(byte => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function deriveKey(address: string): Promise<CryptoKey> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto API is unavailable in this environment");
  }

  const normalized = address.toLowerCase();
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoder.encode(normalized));
  return globalThis.crypto.subtle.importKey("raw", digest, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptWithAddressKey(address: string, message: string): Promise<string> {
  const key = await deriveKey(address);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encodedMessage = encoder.encode(message);

  const cipherBuffer = await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encodedMessage);
  const cipherBytes = new Uint8Array(cipherBuffer);

  return `${toBase64(iv)}:${toBase64(cipherBytes)}`;
}

export async function decryptWithAddressKey(address: string, payload: string): Promise<string> {
  const key = await deriveKey(address);
  const [ivPart, cipherPart] = payload.split(":");

  if (!ivPart || !cipherPart) {
    throw new Error("Invalid ciphertext format");
  }

  const iv = fromBase64(ivPart);
  const cipherBytes = fromBase64(cipherPart);

  const clearBuffer = await globalThis.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
  return new TextDecoder().decode(clearBuffer);
}
