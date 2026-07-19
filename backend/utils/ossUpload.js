const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');
const path = require('path');
const pool = require('../config/mysql');

// 缓存：数据库配置 + S3 客户端
let cachedConfig = null;
let cachedS3Client = null;
let configLoadTime = 0;
const CONFIG_CACHE_TTL = 5 * 60 * 1000; // 5分钟缓存

/**
 * 从数据库读取 OSS 配置，优先使用数据库配置，回退到 .env
 */
async function getOSSConfig() {
  // 缓存未过期则直接返回
  if (cachedConfig && Date.now() - configLoadTime < CONFIG_CACHE_TTL) {
    return { config: cachedConfig, client: cachedS3Client };
  }

  let dbConfig = {};
  try {
    const [rows] = await pool.query(
      "SELECT config_key, config_value FROM app_configs WHERE config_key LIKE 'oss_%'"
    );
    rows.forEach(row => {
      dbConfig[row.config_key] = row.config_value;
    });
  } catch (error) {
    console.warn('从数据库读取OSS配置失败，使用.env配置:', error.message);
  }

  // 数据库配置优先，回退到 .env
  const config = {
    accessKeyId: dbConfig.oss_access_key_id || process.env.OSS_ACCESS_KEY_ID,
    secretAccessKey: dbConfig.oss_access_key_secret || process.env.OSS_ACCESS_KEY_SECRET,
    endpoint: `https://${dbConfig.oss_endpoint || process.env.OSS_ENDPOINT || 'oss-cn-beijing.aliyuncs.com'}`,
    bucket: dbConfig.oss_bucket || process.env.OSS_BUCKET,
    region: dbConfig.oss_region || process.env.OSS_REGION || 'oss-cn-beijing',
    customDomain: dbConfig.oss_custom_domain || process.env.OSS_CUSTOM_DOMAIN
  };

  // 创建 S3 客户端
  const client = new S3Client({
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    },
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: false
  });

  cachedConfig = config;
  cachedS3Client = client;
  configLoadTime = Date.now();

  return { config, client };
}

/**
 * 清除配置缓存（保存配置后调用）
 */
function clearConfigCache() {
  cachedConfig = null;
  cachedS3Client = null;
  configLoadTime = 0;
}

/**
 * 获取文件的Content-Type
 */
function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentTypeMap = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg',
    '.pdf': 'application/pdf'
  };
  return contentTypeMap[ext] || 'application/octet-stream';
}

/**
 * 上传文件到OSS
 */
async function uploadToOSS(localFilePath, objectName = null) {
  try {
    if (!fs.existsSync(localFilePath)) {
      throw new Error(`文件不存在: ${localFilePath}`);
    }

    const { config: OSS_CONFIG, client: s3Client } = await getOSSConfig();

    if (!objectName) {
      const ext = path.extname(localFilePath);
      const timestamp = Date.now();
      const random = Math.random().toString(36).substring(2, 8);
      objectName = `uploads/${timestamp}-${random}${ext}`;
    }

    const fileContent = fs.readFileSync(localFilePath);
    const contentType = getContentType(localFilePath);

    const params = {
      Bucket: OSS_CONFIG.bucket,
      Key: objectName,
      Body: fileContent,
      ContentType: contentType,
      ContentDisposition: 'inline'
    };

    const command = new PutObjectCommand(params);
    await s3Client.send(command);

    const fileUrl = `https://${OSS_CONFIG.customDomain}/${objectName}`;
    console.log('✅ 文件上传成功:', fileUrl);
    
    return fileUrl;
  } catch (error) {
    console.error('❌ 上传失败:', error);
    throw error;
  }
}

/**
 * 上传Buffer到OSS
 */
async function uploadBufferToOSS(buffer, objectName, contentType = 'application/octet-stream') {
  try {
    const { config: OSS_CONFIG, client: s3Client } = await getOSSConfig();

    const params = {
      Bucket: OSS_CONFIG.bucket,
      Key: objectName,
      Body: buffer,
      ContentType: contentType,
      ContentDisposition: 'inline'
    };

    const command = new PutObjectCommand(params);
    await s3Client.send(command);

    const fileUrl = `https://${OSS_CONFIG.customDomain}/${objectName}`;
    console.log('✅ Buffer上传成功:', fileUrl);
    
    return fileUrl;
  } catch (error) {
    console.error('❌ Buffer上传失败:', error);
    throw error;
  }
}

module.exports = {
  uploadToOSS,
  uploadBufferToOSS,
  clearConfigCache
};
