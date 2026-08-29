/**
 * 发行版配置
 * EDITION 决定当前部署是商业版还是个人版：
 *   - commercial: 有会员模式、兑换功能、刷题数量限制（默认）
 *   - personal:   无会员模式、无兑换功能、无刷题数量限制
 *
 * 通过后端 .env 的 EDITION 变量控制，前端通过 GET /api/config/public 读取。
 * 每个客户独立部署时，各自在自己的服务器 .env 中设置即可，互不影响。
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const EDITION = process.env.EDITION || 'commercial';
const IS_PERSONAL = EDITION === 'personal';
const IS_COMMERCIAL = EDITION === 'commercial';

module.exports = {
  EDITION,
  IS_PERSONAL,
  IS_COMMERCIAL
};