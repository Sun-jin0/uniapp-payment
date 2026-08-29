/**
 * 前端功能开关配置
 * 控制个人中心及数学题库页各功能入口的显示、置顶与排序。
 *
 * 配置以数据库 app_configs 表为准：
 *   - feature_<名称>  = true/false     控制入口是否显示
 *   - pinned_<名称>   = true/false     控制入口是否置顶（仅 menu 组有效）
 *   - menu_order      = JSON 数组      菜单组显示顺序
 *   - math_order      = JSON 数组      数学书架工具按钮显示顺序
 * 通过管理后台「系统设置 -> 功能开关」页面可视化配置即可，无需改文件/改代码，
 * 从而避免反复提交小程序审核。
 *
 * group 分类：
 *   - menu:  个人中心可置顶/排序的菜单项（快捷区置顶，未置顶落列表区）
 *   - fixed: 个人中心固定位置入口（头像框/编辑资料/复制ID/退出登录），不参与排序
 *   - math:  数学题库页 math-bookshelf 顶部工具按钮
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { IS_PERSONAL } = require('./edition');

// 默认功能开关（商业版默认全部开启），作为数据库无记录时的兜底值
const DEFAULTS = {
  // menu 组
  printMiniProgram: true,
  qqGroups: true,
  checkin: true,
  drawCard: true,
  membership: true,
  ranking: true,
  collection: true,
  privacyPolicy: true,
  clearCache: true,
  // fixed 组
  avatarFrame: true,
  editProfile: true,
  copyUserId: true,
  logout: true,
  // math 组
  mathKnowledgePoint: true,
  mathSmartPaper: true,
  mathPaper: true,
  mathSearch: true,
  mathFavorites: true
};

// 个人版硬性覆盖（个人版无会员模式，会员入口强制关闭，不受后台配置影响）
const PERSONAL_OVERRIDES = {
  membership: false
};

// 功能元信息：含分组、名称、说明
const FEATURE_META = {
  // ===== 个人中心菜单（可置顶/排序） =====
  printMiniProgram: { label: '打印资料', group: 'menu', description: '个人中心「打印资料」入口' },
  qqGroups: { label: 'QQ群讨论', group: 'menu', description: '个人中心「QQ群讨论」入口' },
  checkin: { label: '每日打卡', group: 'menu', description: '个人中心「每日打卡」入口' },
  drawCard: { label: '放松一下', group: 'menu', description: '个人中心「放松一下」抽卡入口' },
  membership: { label: '会员中心', group: 'menu', description: '会员中心入口及 VIP 徽章（个人版强制关闭）' },
  ranking: { label: '排行榜', group: 'menu', description: '个人中心「排行榜」入口' },
  collection: { label: '我的收藏', group: 'menu', description: '个人中心「我的收藏」入口' },
  privacyPolicy: { label: '隐私政策', group: 'menu', description: '个人中心「隐私政策」入口' },
  clearCache: { label: '清除缓存', group: 'menu', description: '个人中心「清除缓存」入口' },
  // ===== 个人中心固定位置（不参与排序） =====
  avatarFrame: { label: '头像框', group: 'fixed', description: '个人中心头像框选择入口' },
  editProfile: { label: '编辑资料', group: 'fixed', description: '个人中心「编辑资料」入口' },
  copyUserId: { label: '复制ID', group: 'fixed', description: '个人中心「复制ID」入口' },
  logout: { label: '退出登录', group: 'fixed', description: '个人中心「退出登录」入口' },
  // ===== 数学书架工具按钮 =====
  mathKnowledgePoint: { label: '考点', group: 'math', description: '数学书架「考点」刷题按钮' },
  mathSmartPaper: { label: '组卷', group: 'math', description: '数学书架「组卷」按钮' },
  mathPaper: { label: '试卷', group: 'math', description: '数学书架「试卷」按钮' },
  mathSearch: { label: '搜题', group: 'math', description: '数学书架「搜题」按钮' },
  mathFavorites: { label: '收藏', group: 'math', description: '数学书架「收藏」按钮' }
};

// 默认排序（用于数据库无记录时兜底）
const DEFAULT_ORDER = {
  menu: [
    'printMiniProgram', 'qqGroups', 'checkin', 'drawCard',
    'membership', 'ranking', 'collection', 'privacyPolicy', 'clearCache'
  ],
  math: [
    'mathKnowledgePoint', 'mathSmartPaper', 'mathPaper', 'mathSearch', 'mathFavorites'
  ]
};

const ENABLED_PREFIX = 'feature_';
const PINNED_PREFIX = 'pinned_';
const ORDER_KEY = 'feature_order'; // 值为 JSON: { menu: [...], math: [...] }

// 内存缓存，降低公开接口读库频率；后台更新时主动失效
let cachedFeatures = null;
let cachedAt = 0;
const CACHE_TTL = 5000; // 5 秒

function parseBool(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  if (typeof value === 'string') {
    const v = value.toLowerCase();
    return v === 'true' || v === '1' || v === 'on' || v === 'yes';
  }
  return false;
}

/**
 * 解析排序配置；缺失/非法时回退默认顺序
 */
function parseOrder(value) {
  const result = { menu: [...DEFAULT_ORDER.menu], math: [...DEFAULT_ORDER.math] };
  if (!value) return result;
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch (e) { return result; }
  }
  if (!parsed || typeof parsed !== 'object') return result;
  for (const group of Object.keys(result)) {
    if (Array.isArray(parsed[group])) {
      result[group] = parsed[group].filter(k => Object.prototype.hasOwnProperty.call(DEFAULTS, k));
      // 补齐缺失项
      for (const k of DEFAULT_ORDER[group]) {
        if (!result[group].includes(k)) result[group].push(k);
      }
    }
  }
  return result;
}

/**
 * 读取当前生效的功能开关（合并默认值 + 数据库覆盖 + 个人版硬性覆盖）
 * 返回结构: { enabled: {名称: bool}, pinned: {名称: bool}, order: {menu:[], math:[]} }
 */
async function getFeatures(force = false) {
  const now = Date.now();
  if (!force && cachedFeatures && now - cachedAt < CACHE_TTL) {
    return cloneCache(cachedFeatures);
  }

  const enabled = { ...DEFAULTS };
  const pinned = {};
  const order = { menu: [...DEFAULT_ORDER.menu], math: [...DEFAULT_ORDER.math] };

  try {
    const pool = require('../config/mysql');
    const [rows] = await pool.query(
      "SELECT config_key, config_value FROM app_configs WHERE config_key LIKE ? OR config_key LIKE ? OR config_key = ?",
      [`${ENABLED_PREFIX}%`, `${PINNED_PREFIX}%`, ORDER_KEY]
    );
    for (const row of rows) {
      const keyStr = (row.config_key || '');
      if (keyStr === ORDER_KEY) {
        Object.assign(order, parseOrder(row.config_value));
      } else if (keyStr.startsWith(ENABLED_PREFIX)) {
        const key = keyStr.slice(ENABLED_PREFIX.length);
        if (Object.prototype.hasOwnProperty.call(enabled, key)) {
          enabled[key] = parseBool(row.config_value);
        }
      } else if (keyStr.startsWith(PINNED_PREFIX)) {
        const key = keyStr.slice(PINNED_PREFIX.length);
        if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) {
          pinned[key] = parseBool(row.config_value);
        }
      }
    }
  } catch (err) {
    console.error('[features] 读取功能开关配置失败，使用默认值:', err.message);
  }

  // 个人版硬性覆盖放在最后，确保会员入口强制关闭（同时置顶无效）
  if (IS_PERSONAL) {
    Object.assign(enabled, PERSONAL_OVERRIDES);
    pinned.membership = undefined;
  }

  cachedFeatures = { enabled, pinned, order };
  cachedAt = Date.now();
  return cloneCache(cachedFeatures);
}

function cloneCache(cache) {
  return {
    enabled: { ...(cache.enabled || {}) },
    pinned: { ...(cache.pinned || {}) },
    order: {
      menu: [...((cache.order && cache.order.menu) || DEFAULT_ORDER.menu)],
      math: [...((cache.order && cache.order.math) || DEFAULT_ORDER.math)]
    }
  };
}

function clearCache() {
  cachedFeatures = null;
  cachedAt = 0;
}

async function upsert(pool, key, value, description) {
  const [rows] = await pool.query('SELECT id FROM app_configs WHERE config_key = ?', [key]);
  if (rows.length > 0) {
    await pool.query('UPDATE app_configs SET config_value = ?, description = ? WHERE config_key = ?', [value, description, key]);
  } else {
    await pool.query('INSERT INTO app_configs (config_key, config_value, description) VALUES (?, ?, ?)', [key, value, description]);
  }
}

/**
 * 写入功能开关配置（upsert 到 app_configs 表）
 * @param {Object} payload 形如 { enabled: {name: bool}, pinned: {name: bool}, order: {menu:[], math:[]} }
 */
async function updateFeatures(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('无效的功能开关配置');
  }
  const pool = require('../config/mysql');
  const enabledMap = (payload.enabled && typeof payload.enabled === 'object') ? payload.enabled : {};
  const pinnedMap = (payload.pinned && typeof payload.pinned === 'object') ? payload.pinned : {};

  for (const [key, value] of Object.entries(enabledMap)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) continue;
    const configValue = parseBool(value) ? 'true' : 'false';
    const desc = (FEATURE_META[key] && FEATURE_META[key].label) || key;
    await upsert(pool, ENABLED_PREFIX + key, configValue, `${desc}功能开关`);
  }

  for (const [key, value] of Object.entries(pinnedMap)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) continue;
    const configValue = parseBool(value) ? 'true' : 'false';
    const desc = (FEATURE_META[key] && FEATURE_META[key].label) || key;
    await upsert(pool, PINNED_PREFIX + key, configValue, `${desc}置顶`);
  }

  // 排序配置：仅当显式传入时更新
  if (payload.order && typeof payload.order === 'object') {
    const normalized = parseOrder(payload.order);
    await upsert(pool, ORDER_KEY, JSON.stringify(normalized), '功能入口排序配置');
  }

  clearCache();
  return getFeatures(true);
}

module.exports = {
  getFeatures,
  updateFeatures,
  clearCache,
  DEFAULTS,
  PERSONAL_OVERRIDES,
  FEATURE_META,
  DEFAULT_ORDER
};