/**
 * 内容解密工具 - 跨平台版
 * 支持 H5（Web Crypto API）和微信小程序（@noble 纯JS实现）
 * 
 * 解密流程: 密文 → 外层解密(keyB) → 内层解密(keyA) → parse → 原始数据
 */

import { getLayer1Key, getLayer2Key } from './keyObfuscation.js';
import { gcm } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';

const _SL = 16;   // salt length
const _IL = 12;   // iv length
const _AL = 16;   // auth tag length
const _I1 = 10000; // layer1 iterations
const _I2 = 8000;  // layer2 iterations

// 检测 Web Crypto API 是否可用
const _hasWebCrypto = typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined';

/**
 * base64 字符串 → Uint8Array（跨平台兼容）
 */
function _b64ToBytes(b64) {
  if (typeof atob === 'function') {
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  }
  // 手动 base64 解码（小程序 atob 不可用时）
  const lookup = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const len = b64.length;
  let bytes = [];
  for (let i = 0; i < len; i += 4) {
    const a = lookup.indexOf(b64[i]);
    const b = lookup.indexOf(b64[i + 1]);
    const c = b64[i + 2] === '=' ? -1 : lookup.indexOf(b64[i + 2]);
    const d = b64[i + 3] === '=' ? -1 : lookup.indexOf(b64[i + 3]);
    bytes.push((a << 2) | (b >> 4));
    if (c !== -1) bytes.push(((b & 0xF) << 4) | (c >> 2));
    if (d !== -1) bytes.push(((c & 0x3) << 6) | d);
  }
  return new Uint8Array(bytes);
}

/**
 * 字符串 → Uint8Array（跨平台兼容）
 */
function _strToBytes(str) {
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(str);
  }
  // 手动 UTF-8 编码
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
    } else if (c >= 0xD800 && c <= 0xDBFF) {
      // surrogate pair
      const hi = c;
      const lo = str.charCodeAt(++i);
      c = (hi - 0xD800) * 0x400 + (lo - 0xDC00) + 0x10000;
      bytes.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 0x3F), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    } else {
      bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Uint8Array → 字符串（跨平台兼容）
 */
function _bytesToStr(bytes) {
  if (typeof TextDecoder === 'function') {
    return new TextDecoder().decode(bytes);
  }
  // 手动 UTF-8 解码
  let str = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    let c = arr[i];
    if (c < 0x80) {
      str += String.fromCharCode(c);
    } else if (c < 0xE0) {
      str += String.fromCharCode(((c & 0x1F) << 6) | (arr[++i] & 0x3F));
    } else if (c < 0xF0) {
      str += String.fromCharCode(((c & 0x0F) << 12) | ((arr[++i] & 0x3F) << 6) | (arr[++i] & 0x3F));
    } else {
      const cp = ((c & 0x07) << 18) | ((arr[++i] & 0x3F) << 12) | ((arr[++i] & 0x3F) << 6) | (arr[++i] & 0x3F);
      const hi = Math.floor((cp - 0x10000) / 0x400) + 0xD800;
      const lo = ((cp - 0x10000) % 0x400) + 0xDC00;
      str += String.fromCharCode(hi, lo);
    }
  }
  return str;
}

/**
 * base64 编码（跨平台兼容）
 */
function _btoa(str) {
  if (typeof btoa === 'function') return btoa(str);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < str.length; i += 3) {
    const a = str.charCodeAt(i);
    const b = str.charCodeAt(i + 1);
    const c = str.charCodeAt(i + 2);
    output += chars[(a >> 2)] + chars[((a & 3) << 4) | (b >> 4)];
    output += isNaN(b) ? '=' : chars[((b & 15) << 2) | (c >> 6)];
    output += isNaN(c) ? '=' : chars[c & 63];
  }
  return output;
}

// ======================== 解密核心 ========================

/**
 * PBKDF2 密钥派生 + AES-256-GCM 解密（@noble 纯JS实现，跨平台通用）
 */
function _nobleDecrypt(encryptedBase64, passphrase, iterations) {
  if (!encryptedBase64 || typeof encryptedBase64 !== 'string') return encryptedBase64;

  const combined = _b64ToBytes(encryptedBase64);
  const salt = combined.slice(0, _SL);
  const iv = combined.slice(_SL, _SL + _IL);
  const authTag = combined.slice(_SL + _IL, _SL + _IL + _AL);
  const ciphertext = combined.slice(_SL + _IL + _AL);

  // PBKDF2 派生密钥
  const keyBytes = pbkdf2(sha256, _strToBytes(passphrase), salt, { c: iterations, dkLen: 32 });

  // AES-GCM 解密：需要 ciphertext + authTag 拼接
  const encryptedData = new Uint8Array(ciphertext.length + authTag.length);
  encryptedData.set(ciphertext, 0);
  encryptedData.set(authTag, ciphertext.length);

  const decrypted = gcm(keyBytes, iv).decrypt(encryptedData);
  return _bytesToStr(decrypted);
}

/**
 * Web Crypto API 解密（H5环境，性能更好）
 */
async function _webCryptoDecrypt(encryptedBase64, passphrase, iterations) {
  if (!encryptedBase64 || typeof encryptedBase64 !== 'string') return encryptedBase64;

  const combined = _b64ToBytes(encryptedBase64);
  const salt = combined.slice(0, _SL);
  const iv = combined.slice(_SL, _SL + _IL);
  const authTag = combined.slice(_SL + _IL, _SL + _IL + _AL);
  const ciphertext = combined.slice(_SL + _IL + _AL);

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const encryptedData = new Uint8Array(ciphertext.length + authTag.length);
  encryptedData.set(ciphertext, 0);
  encryptedData.set(authTag, ciphertext.length);

  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encryptedData);
  return new TextDecoder().decode(decrypted);
}

/**
 * 统一解密入口（自动选择平台实现）
 */
async function _decrypt(encryptedBase64, passphrase, iterations) {
  if (_hasWebCrypto) {
    return await _webCryptoDecrypt(encryptedBase64, passphrase, iterations);
  }
  // 小程序环境使用 @noble 纯JS实现（同步，包装为Promise保持接口一致）
  return _nobleDecrypt(encryptedBase64, passphrase, iterations);
}

// ======================== 对外接口 ========================

/**
 * 单层解密（兼容旧版本）
 */
async function decryptField(encryptedBase64) {
  if (!encryptedBase64 || typeof encryptedBase64 !== 'string') return encryptedBase64;
  try {
    return await _decrypt(encryptedBase64, getLayer2Key(), 10000);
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
    const decryptedStr = await _decrypt(encryptedData, getLayer2Key(), 10000);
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
    const layer1Result = await _decrypt(encryptedData, getLayer2Key(), _I2);
    const plaintext = await _decrypt(layer1Result, getLayer1Key(), _I1);
    return JSON.parse(plaintext);
  } catch (e) {
    console.error('双层解密失败:', e.message);
    return null;
  }
}

export { decryptField, decryptResponseData, doubleDecryptResponseData };
export default { decryptField, decryptResponseData, doubleDecryptResponseData };
