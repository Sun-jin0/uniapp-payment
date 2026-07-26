/**
 * 内容加密工具 - 双层 AES-256-GCM + PBKDF2
 * 用于加密 API 响应中的数据
 * 
 * 双层加密流程:
 *   Layer1: AES-256-GCM + PBKDF2 (密钥A, 10000次迭代)
 *   Layer2: AES-256-GCM + PBKDF2 (密钥B, 8000次迭代)
 * 
 * 格式: base64( salt[16] + iv[12] + authTag[16] + ciphertext )
 */

const crypto = require('crypto');

// ---- 通用参数 ----
const SALT_LEN = 16;
const IV_LEN = 12;      // AES-GCM 推荐 12 字节 IV
const AUTH_TAG_LEN = 16; // GCM 认证标签 16 字节
const KEY_LEN = 32;      // AES-256 需要 32 字节密钥

// ---- 旧密钥（兼容） ----
const PASSPHRASE = 'yizhansa';

// ---- 双层加密密钥（从环境变量读取，有默认值） ----
const LAYER1_KEY = process.env.ENCRYPT_KEY_A || 'QbankGcmKey2026!';
const LAYER2_KEY = process.env.ENCRYPT_KEY_B || 'QbankCbcKey2026!';
const LAYER1_ITERATIONS = 10000;
const LAYER2_ITERATIONS = 8000;

/**
 * 使用 PBKDF2 从密码派生 AES-256 密钥
 */
function deriveKey(password, salt, iterations = 10000) {
  return crypto.pbkdf2Sync(password, salt, iterations, KEY_LEN, 'sha256');
}

/**
 * AES-256-GCM 加密（支持自定义 passphrase 和迭代次数）
 * @param {string} plaintext - 要加密的字符串
 * @param {string} passphrase - 密码
 * @param {number} iterations - PBKDF2 迭代次数
 * @returns {string} base64 编码的加密数据
 */
function encryptWithPassphrase(plaintext, passphrase, iterations = 10000) {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt, iterations);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  // 组合: salt + iv + authTag + ciphertext
  const combined = Buffer.concat([salt, iv, authTag, encrypted]);
  return combined.toString('base64');
}

/**
 * AES-256-GCM 解密（支持自定义 passphrase 和迭代次数）
 * @param {string} encryptedBase64 - base64 编码的加密数据
 * @param {string} passphrase - 密码
 * @param {number} iterations - PBKDF2 迭代次数
 * @returns {string} 解密后的字符串
 */
function decryptWithPassphrase(encryptedBase64, passphrase, iterations = 10000) {
  const combined = Buffer.from(encryptedBase64, 'base64');

  const salt = combined.subarray(0, SALT_LEN);
  const iv = combined.subarray(SALT_LEN, SALT_LEN + IV_LEN);
  const authTag = combined.subarray(SALT_LEN + IV_LEN, SALT_LEN + IV_LEN + AUTH_TAG_LEN);
  const ciphertext = combined.subarray(SALT_LEN + IV_LEN + AUTH_TAG_LEN);

  const key = deriveKey(passphrase, salt, iterations);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

// ---- 兼容旧接口（使用旧密钥 'yizhansa'） ----

/**
 * 单层加密（兼容旧接口，使用旧密钥）
 */
function encryptContent(data) {
  const plaintext = typeof data === 'string' ? data : JSON.stringify(data);
  return encryptWithPassphrase(plaintext, PASSPHRASE, 10000);
}

/**
 * 单层解密（兼容旧接口）
 */
function decryptContent(encryptedBase64) {
  return decryptWithPassphrase(encryptedBase64, PASSPHRASE, 10000);
}

// ---- 双层加密/解密 ----

/**
 * 双层加密：先 Layer1(GCM+PBKDF2 keyA) 再 Layer2(GCM+PBKDF2 keyB)
 * @param {string|object} data - 要加密的数据（对象会自动 JSON 序列化）
 * @returns {string} 双层加密后的 base64 字符串
 */
function doubleEncrypt(data) {
  const plaintext = typeof data === 'string' ? data : JSON.stringify(data);
  // Layer 1: AES-256-GCM + PBKDF2 (密钥A, 10000次)
  const layer1Result = encryptWithPassphrase(plaintext, LAYER1_KEY, LAYER1_ITERATIONS);
  // Layer 2: AES-256-GCM + PBKDF2 (密钥B, 8000次)
  const layer2Result = encryptWithPassphrase(layer1Result, LAYER2_KEY, LAYER2_ITERATIONS);
  return layer2Result;
}

/**
 * 双层解密：先 Layer2 解密再 Layer1 解密
 * @param {string} encryptedBase64 - 双层加密的 base64 字符串
 * @returns {string} 解密后的字符串
 */
function doubleDecrypt(encryptedBase64) {
  // Layer 2 解密
  const layer1Result = decryptWithPassphrase(encryptedBase64, LAYER2_KEY, LAYER2_ITERATIONS);
  // Layer 1 解密
  const plaintext = decryptWithPassphrase(layer1Result, LAYER1_KEY, LAYER1_ITERATIONS);
  return plaintext;
}

/**
 * 加密题目列表中的敏感字段（逐字段加密，兼容旧逻辑）
 */
function encryptQuestionFields(questions) {
  const SENSITIVE_FIELDS = ['stem', 'optionA', 'optionB', 'optionC', 'optionD', 'optionE', 'optionF', 'answer', 'explanation', 'analysis'];
  
  return questions.map(q => {
    const encrypted = { ...q };
    for (const field of SENSITIVE_FIELDS) {
      if (encrypted[field]) {
        encrypted[field] = encryptContent(encrypted[field]);
      }
    }
    encrypted._encrypted = true;
    return encrypted;
  });
}

/**
 * 解密题目列表中的敏感字段（兼容旧逻辑）
 */
function decryptQuestionFields(questions) {
  const SENSITIVE_FIELDS = ['stem', 'optionA', 'optionB', 'optionC', 'optionD', 'optionE', 'optionF', 'answer', 'explanation', 'analysis'];
  
  return questions.map(q => {
    if (!q._encrypted) return q;
    const decrypted = { ...q };
    for (const field of SENSITIVE_FIELDS) {
      if (decrypted[field]) {
        decrypted[field] = decryptContent(decrypted[field]);
      }
    }
    delete decrypted._encrypted;
    return decrypted;
  });
}

module.exports = {
  encryptContent,
  decryptContent,
  encryptWithPassphrase,
  decryptWithPassphrase,
  encryptQuestionFields,
  decryptQuestionFields,
  doubleEncrypt,
  doubleDecrypt,
};
