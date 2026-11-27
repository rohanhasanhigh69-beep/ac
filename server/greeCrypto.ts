import crypto from 'node:crypto';

// Standard GREE V1 generic AES-128-ECB key used during LAN discovery & bind handshake
export const GREE_GENERIC_AES_KEY = 'a3K8Bx%2r8Y7#xDh';

// Standard GREE V2 (FW V2.0.0+) AES-128-GCM constants
export const GREE_V2_GENERIC_KEY = '{yxAHAY_Lm6pbC/<';
export const GREE_V2_NONCE = Buffer.from([
  0x54, 0x40, 0x78, 0x44, 0x49, 0x67, 0x5a, 0x51, 0x6c, 0x5e, 0x63, 0x13,
]);
const GREE_V2_AAD = Buffer.from('qualcomm-test', 'utf8');

export function encryptGreeV1(
  payload: unknown,
  key: string = GREE_GENERIC_AES_KEY,
): string {
  const keyBuf = Buffer.from(key, 'utf8');
  if (keyBuf.length !== 16) {
    throw new Error(`GREE AES-128 key must be 16 bytes, received ${keyBuf.length}`);
  }
  const plaintext =
    typeof payload === 'string' ? payload : JSON.stringify(payload);
  const cipher = crypto.createCipheriv('aes-128-ecb', keyBuf, null);
  cipher.setAutoPadding(true);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return encrypted.toString('base64');
}

export function decryptGreeV1<T = Record<string, unknown>>(
  base64Pack: string,
  key: string = GREE_GENERIC_AES_KEY,
): T {
  const keyBuf = Buffer.from(key, 'utf8');
  if (keyBuf.length !== 16) {
    throw new Error(`GREE AES-128 key must be 16 bytes, received ${keyBuf.length}`);
  }
  const decipher = crypto.createDecipheriv('aes-128-ecb', keyBuf, null);
  decipher.setAutoPadding(true);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(base64Pack, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(decrypted) as T;
}

export function encryptGreeV2(
  payload: unknown,
  key: string | Buffer = GREE_V2_GENERIC_KEY,
  nonce: Buffer = GREE_V2_NONCE,
): { pack: string; tag: string; nonce: string } {
  const keyBuf = typeof key === 'string' ? Buffer.from(key, 'utf8') : key;
  if (keyBuf.length !== 16) {
    throw new Error(`GREE V2 AES-128-GCM key must be 16 bytes, received ${keyBuf.length}`);
  }
  const plaintext =
    typeof payload === 'string' ? payload : JSON.stringify(payload);
  const cipher = crypto.createCipheriv('aes-128-gcm', keyBuf, nonce);
  cipher.setAAD(GREE_V2_AAD);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    pack: encrypted.toString('base64'),
    tag: tag.toString('base64'),
    nonce: nonce.toString('base64'),
  };
}

export function decryptGreeV2<T = Record<string, unknown>>(
  base64Pack: string,
  base64Tag: string,
  key: string | Buffer = GREE_V2_GENERIC_KEY,
  nonce: Buffer | string = GREE_V2_NONCE,
): T {
  const keyBuf = typeof key === 'string' ? Buffer.from(key, 'utf8') : key;
  if (keyBuf.length !== 16) {
    throw new Error(`GREE V2 AES-128-GCM key must be 16 bytes, received ${keyBuf.length}`);
  }
  const nonceBuf =
    typeof nonce === 'string' ? Buffer.from(nonce, 'base64') : nonce;
  const decipher = crypto.createDecipheriv('aes-128-gcm', keyBuf, nonceBuf);
  decipher.setAAD(GREE_V2_AAD);
  decipher.setAuthTag(Buffer.from(base64Tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(base64Pack, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(decrypted) as T;
}
