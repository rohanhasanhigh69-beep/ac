import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GREE_GENERIC_AES_KEY,
  GREE_V2_GENERIC_KEY,
  decryptGreeV1,
  decryptGreeV2,
  encryptGreeV1,
  encryptGreeV2,
} from './greeCrypto';

test('GREE V1 AES-128-ECB encrypts and decrypts bind & command packets cleanly', () => {
  const payload = {
    t: 'cmd',
    opt: ['Pow', 'Mod', 'SetTem'],
    p: [1, 1, 23],
    mac: 'f4911e123456',
  };
  const encoded = encryptGreeV1(payload, GREE_GENERIC_AES_KEY);
  assert.ok(encoded.length > 0);
  const decoded = decryptGreeV1<typeof payload>(encoded, GREE_GENERIC_AES_KEY);
  assert.deepEqual(decoded, payload);
});

test('GREE V2 AES-128-GCM encrypts and authenticates bind & status packets with static nonce and AAD', () => {
  const payload = { mac: '9424b8d0d34e', t: 'bind', uid: 0 };
  const { pack, tag } = encryptGreeV2(payload, GREE_V2_GENERIC_KEY);
  assert.ok(pack.length > 0);
  assert.ok(tag.length > 0);
  const decoded = decryptGreeV2<typeof payload>(pack, tag, GREE_V2_GENERIC_KEY);
  assert.deepEqual(decoded, payload);
});
