/**
 * 初始化系统配置数据
 * 将 .env 中的 OSS 和微信支付配置写入 app_configs 表
 * 用法: node scripts/seedSystemConfigs.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const pool = require('../config/mysql');

const systemConfigs = [
  { key: 'oss_access_key_id', value: process.env.OSS_ACCESS_KEY_ID || '', description: '阿里云 OSS AccessKey ID' },
  { key: 'oss_access_key_secret', value: process.env.OSS_ACCESS_KEY_SECRET || '', description: '阿里云 OSS AccessKey Secret' },
  { key: 'oss_bucket', value: process.env.OSS_BUCKET || '', description: '阿里云 OSS Bucket' },
  { key: 'oss_endpoint', value: process.env.OSS_ENDPOINT || '', description: '阿里云 OSS Endpoint' },
  { key: 'oss_region', value: process.env.OSS_REGION || '', description: '阿里云 OSS Region' },
  { key: 'oss_custom_domain', value: process.env.OSS_CUSTOM_DOMAIN || '', description: '阿里云 OSS 自定义域名' },
  { key: 'wx_app_id', value: process.env.WX_APP_ID || '', description: '微信小程序 AppID' },
  { key: 'wx_app_secret', value: process.env.WX_APP_SECRET || '', description: '微信小程序 AppSecret' },
  { key: 'wx_pay_mch_id', value: process.env.WX_PAY_MCH_ID || '', description: '微信支付商户号' },
  { key: 'wx_pay_api_v3_key', value: process.env.WX_PAY_API_V3_KEY || '', description: '微信支付 APIv3 密钥' },
  { key: 'wx_pay_cert_serial_no', value: process.env.WX_PAY_CERT_SERIAL_NO || '', description: '微信支付证书序列号' },
  { key: 'wx_pay_cert_path', value: process.env.WX_PAY_CERT_PATH || '', description: '微信支付证书路径' },
  { key: 'wx_pay_key_path', value: process.env.WX_PAY_KEY_PATH || '', description: '微信支付私钥路径' },
  { key: 'frontend_url', value: process.env.FRONTEND_URL || '', description: '前端 URL 地址' },
];

async function seed() {
  try {
    for (const config of systemConfigs) {
      if (!config.value) {
        console.log(`跳过空值: ${config.key}`);
        continue;
      }
      const [rows] = await pool.query('SELECT id FROM app_configs WHERE config_key = ?', [config.key]);
      if (rows.length > 0) {
        await pool.query('UPDATE app_configs SET config_value = ?, description = ? WHERE config_key = ?', [config.value, config.description, config.key]);
        console.log(`更新: ${config.key} = ${config.value.substring(0, 8)}...`);
      } else {
        await pool.query('INSERT INTO app_configs (config_key, config_value, description) VALUES (?, ?, ?)', [config.key, config.value, config.description]);
        console.log(`插入: ${config.key} = ${config.value.substring(0, 8)}...`);
      }
    }
    console.log('\n系统配置初始化完成！');
    process.exit(0);
  } catch (error) {
    console.error('初始化失败:', error);
    process.exit(1);
  }
}

seed();
