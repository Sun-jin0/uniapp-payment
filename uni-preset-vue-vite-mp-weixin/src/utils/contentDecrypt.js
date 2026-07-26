/**
 * 内容解密工具
 * 与后端加密逻辑配套
 * 
 * 解密流程: 密文 → 外层解密(keyB) → 内层解密(keyA) → parse → 原始数据
 */

import { getLayer1Key, getLayer2Key } from './keyObfuscation.js';

const _SL = 16;   // salt length
const _IL = 12;   // iv length
const _AL = 16;   // auth tag length
const _I1 = 10000; // layer1 iterations
const _I2 = 8000;  // layer2 iterations

async function _dk(p, s, i) {
  const e = new TextEncoder();
  const km = await crypto.subtle.importKey('raw', e.encode(p), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: s, iterations: i, hash: 'SHA-256' },
    km,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
}

async function _dp(b64, passphrase, iterations) {
  if (!b64 || typeof b64 !== 'string') return b64;
  const combined = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const salt = combined.slice(0, _SL);
  const iv = combined.slice(_SL, _SL + _IL);
  const at = combined.slice(_SL + _IL, _SL + _IL + _AL);
  const ct = combined.slice(_SL + _IL + _AL);
  const key = await _dk(passphrase, salt, iterations);
  const ed = new Uint8Array(ct.length + at.length);
  ed.set(ct, 0);
  ed.set(at, ct.length);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ed);
  return new TextDecoder().decode(decrypted);
}

/**
 * 单层解密（兼容旧版本）
 */
async function decryptField(encryptedBase64) {
  if (!encryptedBase64 || typeof encryptedBase64 !== 'string') return encryptedBase64;
  try {
    return await _dp(encryptedBase64, getLayer2Key(), 10000);
  } catch (e) {
    console.error('单层解密失败:', e.message);
    return encryptedBase64;
  }
}

/**
 * 单层解密整个响应 data（兼容旧版本）
 */
async function decryptResponseData(encryptedData) {
  if (!encryptedData || typeof encryptedData !== 'string') return encryptedData;
  try {
    const decryptedStr = await _dp(encryptedData, getLayer2Key(), 10000);
    return JSON.parse(decryptedStr);
  } catch (e) {
    console.error('单层数据解密失败:', e.message);
    return null;
  }
}

/**
 * 双层解密整个响应 data
 * 先外层(keyB) 再内层(keyA)
 */
async function doubleDecryptResponseData(encryptedData) {
  if (!encryptedData || typeof encryptedData !== 'string') return encryptedData;
  try {
    const layer1Result = await _dp(encryptedData, getLayer2Key(), _I2);
    const plaintext = await _dp(layer1Result, getLayer1Key(), _I1);
    return JSON.parse(plaintext);
  } catch (e) {
    console.error('双层解密失败:', e.message);
    return null;
  }
}

export { decryptField, decryptResponseData, doubleDecryptResponseData };
export default { decryptField, decryptResponseData, doubleDecryptResponseData };
