/**
 * Token 加密工具 — 参照 crawler.py 的 AES-CBC + EVP_BytesToKey 机制
 * 用于生成和验证 x-encrypted-token 请求头
 */
const crypto = require('crypto');

const PASSPHRASE = 'yizhansa';
const KEY_LEN = 32;
const IV_LEN = 16;
const TOKEN_TTL_MS = 5 * 60 * 1000; // 5 分钟有效期

/**
 * 模拟 CryptoJS 的 EVP_BytesToKey 密钥派生
 */
function evpBytesToKey(password, salt) {
  const md5 = (data) => crypto.createHash('md5').update(data).digest();
  let d = Buffer.alloc(0);
  let dtot = Buffer.alloc(0);
  while (dtot.length < KEY_LEN + IV_LEN) {
    d = md5(Buffer.concat([d, password, salt]));
    dtot = Buffer.concat([dtot, d]);
  }
  return {
    key: dtot.subarray(0, KEY_LEN),
    iv: dtot.subarray(KEY_LEN, KEY_LEN + IV_LEN),
  };
}

/**
 * AES-CBC 加密（与 CryptoJS.AES.encrypt 兼容）
 */
function aesEncrypt(plaintext, passphrase) {
  const password = Buffer.from(passphrase, 'utf-8');
  const salt = crypto.randomBytes(8);
  const { key, iv } = evpBytesToKey(password, salt);

  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(plaintext, 'utf-8');
  encrypted = Buffer.concat([encrypted, cipher.final()]);

  // CryptoJS 格式: "Salted__" + salt + ciphertext
  const result = Buffer.concat([Buffer.from('Salted__'), salt, encrypted]);
  return result.toString('base64');
}

/**
 * AES-CBC 解密
 */
function aesDecrypt(encryptedBase64, passphrase) {
  const password = Buffer.from(passphrase, 'utf-8');
  const data = Buffer.from(encryptedBase64, 'base64');

  // 检查 "Salted__" 前缀
  if (data.subarray(0, 8).toString() !== 'Salted__') {
    throw new Error('Invalid encrypted data format');
  }

  const salt = data.subarray(8, 16);
  const ciphertext = data.subarray(16);
  const { key, iv } = evpBytesToKey(password, salt);

  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let decrypted = decipher.update(ciphertext);
  decrypted = Buffer.concat([decrypted, decipher.final()]);

  return decrypted.toString('utf-8');
}

/**
 * 生成加密 token（登录时返回给前端的 rawToken 用此方法加密）
 * 格式: base64Encode( AES.encrypt(rawToken + "#" + timestamp, passphrase ) + "#" + timestamp )
 */
function generateEncryptedToken(rawToken, timestamp) {
  if (!timestamp) timestamp = Date.now();
  const plaintext = `${rawToken}#${timestamp}`;
  const aesResult = aesEncrypt(plaintext, PASSPHRASE);
  const combined = `${aesResult}#${timestamp}`;
  return Buffer.from(combined).toString('base64');
}

/**
 * 解密请求中的 encrypted token
 * 返回 { rawToken, timestamp } 或 null
 */
function decryptRequestToken(encryptedToken) {
  try {
    const combined = Buffer.from(encryptedToken, 'base64').toString('utf-8');
    const lastHash = combined.lastIndexOf('#');
    if (lastHash === -1) return null;

    const timestamp = parseInt(combined.substring(lastHash + 1));
    const aesPart = combined.substring(0, lastHash);

    const plaintext = aesDecrypt(aesPart, PASSPHRASE);
    const hashIndex = plaintext.indexOf('#');
    if (hashIndex === -1) return null;

    const rawToken = plaintext.substring(0, hashIndex);
    const decryptedTs = parseInt(plaintext.substring(hashIndex + 1));

    // 验证时间戳一致性
    if (decryptedTs !== timestamp) return null;

    // 验证时间戳在有效期内（5分钟）
    const now = Date.now();
    if (Math.abs(now - timestamp) > TOKEN_TTL_MS) return null;

    return { rawToken, timestamp };
  } catch (e) {
    return null;
  }
}

/**
 * 生成随机 rawToken（16位）
 */
function generateRawToken() {
  return crypto.randomBytes(12).toString('hex').substring(0, 16);
}

/**
 * 验证 HMAC-SHA256 签名 token（与前端 Web Crypto API 生成的格式一致）
 * 格式: base64Decode(encryptedToken) → "sigHex#rawToken#timestamp"
 * 验证: HMAC-SHA256(rawToken + "#" + timestamp, passphrase) === sigHex
 * 返回 { rawToken, timestamp } 或 null
 */
function verifyHmacToken(encryptedToken) {
  try {
    if (!encryptedToken) return null;

    const combined = Buffer.from(encryptedToken, 'base64').toString('utf-8');
    const parts = combined.split('#');
    if (parts.length !== 3) return null;

    const [sigHex, rawToken, tsStr] = parts;
    const timestamp = parseInt(tsStr, 10);
    if (!rawToken || isNaN(timestamp)) return null;

    // 验证时间戳在有效期内（5分钟）
    const now = Date.now();
    if (Math.abs(now - timestamp) > TOKEN_TTL_MS) {
      console.warn('HMAC token 时间戳过期:', { timestamp, now, diff: now - timestamp });
      return null;
    }

    // 计算 HMAC-SHA256 并比对
    const message = `${rawToken}#${timestamp}`;
    const hmac = crypto.createHmac('sha256', PASSPHRASE);
    const expectedSig = hmac.update(message).digest('hex');

    if (sigHex !== expectedSig) {
      console.warn('HMAC 签名不匹配');
      return null;
    }

    return { rawToken, timestamp };
  } catch (e) {
    console.error('verifyHmacToken error:', e.message);
    return null;
  }
}

module.exports = {
  generateEncryptedToken,
  decryptRequestToken,
  verifyHmacToken,
  generateRawToken,
  aesEncrypt,
  aesDecrypt,
};
