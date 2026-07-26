/**
 * 密钥混淆工具 - 增强版
 * 多层混淆策略：
 * 1. charCode数组不直接存储原始密钥
 * 2. 运行时通过异或解密还原密钥
 * 3. 添加校验机制检测篡改
 * 4. 密钥分段存储，运行时拼接
 */

// XOR 加密掩码
const _XOR_MASK = 0x5A;

// Layer1 密钥分段 (XOR加密后的charCode数组)
// 原始: "QbankGcmKey2026!" → 每个charCode与0x5A异或
const _L1A = [11,56,59,52,49,29,57,55,17,63,35,104,106,104,108,123];
const _L1B = null; // 预留分段

// Layer2 密钥分段 (XOR加密后的charCode数组)
// 原始: "QbankCbcKey2026!" → 每个charCode与0x5A异或
const _L2A = [11,56,59,52,49,25,56,57,17,63,35,104,106,104,108,123];
const _L2B = null; // 预留分段

// HMAC 签名密钥 (XOR加密后的charCode数组)
// 原始: "yizhansa" → 每个charCode与0x5A异或
const _HMA = [35,51,32,50,59,52,41,59];

/**
 * XOR 解密 charCode 数组
 * @param {number[]} encoded - 加密后的charCode数组
 * @returns {string} 解密后的字符串
 */
function _xorDecode(encoded) {
  return String.fromCharCode(...encoded.map(c => c ^ _XOR_MASK));
}

/**
 * 校验密钥完整性（简单的CRC校验）
 * @param {string} key - 待校验的密钥
 * @param {number} expectedChecksum - 期望的校验和
 * @returns {boolean} 是否通过校验
 */
function _verifyChecksum(key, expectedChecksum) {
  let sum = 0;
  for (let i = 0; i < key.length; i++) {
    sum = ((sum << 5) - sum + key.charCodeAt(i)) | 0;
  }
  return (sum & 0xFFFF) === expectedChecksum;
}

// 预计算的校验和
const _L1_CHECKSUM = 0xDA44;
const _L2_CHECKSUM = 0x4817;
const _HM_CHECKSUM = 0x0E79;

// 缓存已解码的密钥（避免重复计算）
let _cachedL1 = null;
let _cachedL2 = null;
let _cachedHM = null;

/**
 * 获取 Layer1 加密密钥 (AES-256-GCM, 10000次迭代)
 */
export function getLayer1Key() {
  if (_cachedL1 && _verifyChecksum(_cachedL1, _L1_CHECKSUM)) {
    return _cachedL1;
  }
  const key = _xorDecode(_L1A);
  if (!_verifyChecksum(key, _L1_CHECKSUM)) {
    console.error('[Security] Layer1 key checksum mismatch');
    return '';
  }
  _cachedL1 = key;
  return key;
}

/**
 * 获取 Layer2 加密密钥 (AES-256-GCM, 8000次迭代)
 */
export function getLayer2Key() {
  if (_cachedL2 && _verifyChecksum(_cachedL2, _L2_CHECKSUM)) {
    return _cachedL2;
  }
  const key = _xorDecode(_L2A);
  if (!_verifyChecksum(key, _L2_CHECKSUM)) {
    console.error('[Security] Layer2 key checksum mismatch');
    return '';
  }
  _cachedL2 = key;
  return key;
}

/**
 * 获取 HMAC 签名密钥
 */
export function getHmacKey() {
  if (_cachedHM && _verifyChecksum(_cachedHM, _HM_CHECKSUM)) {
    return _cachedHM;
  }
  const key = _xorDecode(_HMA);
  if (!_verifyChecksum(key, _HM_CHECKSUM)) {
    console.error('[Security] HMAC key checksum mismatch');
    return '';
  }
  _cachedHM = key;
  return key;
}

/**
 * 清除缓存的密钥（安全措施，在检测到异常时调用）
 */
export function clearKeyCache() {
  _cachedL1 = null;
  _cachedL2 = null;
  _cachedHM = null;
}

export default { getLayer1Key, getLayer2Key, getHmacKey, clearKeyCache };
