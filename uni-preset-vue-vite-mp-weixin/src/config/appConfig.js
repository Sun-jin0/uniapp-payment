/**
 * 发行版配置（前端）
 * 通过后端 GET /api/config/public 动态下发，前端无需改代码即可切换商业版/个人版，
 * 从而避免为版本切换反复提交小程序审核。
 *
 * - 商业版 (commercial): 显示会员中心、兑换、VIP 徽章，有刷题数量限制
 * - 个人版 (personal):   隐藏会员/兑换入口，无刷题数量限制
 *
 * 配置来源优先级：启动时拉取后端接口 -> 本地缓存兜底 -> 默认商业版。
 */
import { ref } from 'vue';
import { BASE_URL } from '@/api/request.js';

const STORAGE_KEY = 'app_edition_config';

// 响应式发行版状态（Vue 模板可直接 v-if 绑定）
export const edition = ref('commercial');
export const isPersonal = ref(false);
export const showMembership = ref(true);
export const showRedeem = ref(true);

// 功能开关（个人中心各入口显隐），默认全部开启
const DEFAULT_FEATURES = {
  printMiniProgram: true,
  qqGroups: true,
  checkin: true,
  drawCard: true,
  membership: true,
  ranking: true,
  collection: true,
  privacyPolicy: true,
  clearCache: true,
  avatarFrame: true,
  editProfile: true,
  copyUserId: true,
  logout: true,
  mathKnowledgePoint: true,
  mathSmartPaper: true,
  mathPaper: true,
  mathSearch: true,
  mathFavorites: true
};
const FEATURE_KEYS = Object.keys(DEFAULT_FEATURES);
export const features = ref({ ...DEFAULT_FEATURES });

// 置顶功能开关（个人中心顶部快捷区），默认无置顶
export const featuresPinned = ref({});

// 功能排序（menu: 菜单组，math: 数学书架按钮组），默认顺序
export const DEFAULT_ORDER = {
  menu: [
    'printMiniProgram', 'qqGroups', 'checkin', 'drawCard',
    'membership', 'ranking', 'collection', 'privacyPolicy', 'clearCache'
  ],
  math: [
    'mathKnowledgePoint', 'mathSmartPaper', 'mathPaper', 'mathSearch', 'mathFavorites'
  ]
};
export const featureOrder = ref({ menu: [...DEFAULT_ORDER.menu], math: [...DEFAULT_ORDER.math] });

let loaded = false;

function applyConfig(data) {
  if (!data || typeof data !== 'object') return;
  edition.value = data.edition || 'commercial';
  isPersonal.value = !!data.isPersonal;
  showMembership.value = data.showMembership !== false;
  showRedeem.value = data.showRedeem !== false;

  // 功能开关：合并后端下发 + 默认值兜底
  const merged = { ...DEFAULT_FEATURES };
  if (data.features && typeof data.features === 'object') {
    for (const key of FEATURE_KEYS) {
      if (data.features[key] !== undefined) {
        merged[key] = data.features[key];
      }
    }
  }
  features.value = merged;

  // 置顶配置：仅后端显式下发时更新
  if (data.featuresPinned && typeof data.featuresPinned === 'object') {
    const pinnedMerged = {};
    for (const key of FEATURE_KEYS) {
      if (data.featuresPinned[key] !== undefined) {
        pinnedMerged[key] = data.featuresPinned[key];
      }
    }
    featuresPinned.value = pinnedMerged;
  }

  // 排序配置：仅后端显式下发时更新
  if (data.featureOrder && typeof data.featureOrder === 'object') {
    const orderMerged = { menu: [...DEFAULT_ORDER.menu], math: [...DEFAULT_ORDER.math] };
    if (Array.isArray(data.featureOrder.menu)) {
      orderMerged.menu = data.featureOrder.menu.filter(k => FEATURE_KEYS.includes(k));
      for (const k of DEFAULT_ORDER.menu) {
        if (!orderMerged.menu.includes(k)) orderMerged.menu.push(k);
      }
    }
    if (Array.isArray(data.featureOrder.math)) {
      orderMerged.math = data.featureOrder.math.filter(k => FEATURE_KEYS.includes(k));
      for (const k of DEFAULT_ORDER.math) {
        if (!orderMerged.math.includes(k)) orderMerged.math.push(k);
      }
    }
    featureOrder.value = orderMerged;
  }

  try {
    uni.setStorageSync(STORAGE_KEY, data);
  } catch (e) {}
}

/**
 * 判断某个功能入口是否显示（供模板 v-if 使用）
 */
export function featureEnabled(name) {
  return features.value[name] !== false;
}

/**
 * 判断某个功能入口是否置顶（供个人中心顶部快捷区渲染使用）
 */
export function featurePinned(name) {
  return featuresPinned.value[name] === true;
}

/**
 * 获取排序后的功能名称列表：按 order 排序，再按 enabled/pinned 过滤
 */
export function getOrderedFeatures(group, filterFn) {
  const orderList = featureOrder.value[group] || DEFAULT_ORDER[group] || [];
  const keys = Object.keys(features.value);
  // 排序后未在 order 中的功能追加到末尾
  const ordered = orderList.filter(k => keys.includes(k));
  for (const k of keys) {
    if (!ordered.includes(k)) ordered.push(k);
  }
  return filterFn ? ordered.filter(filterFn) : ordered;
}

// 模块加载时先用本地缓存初始化，避免冷启动瞬间闪烁
try {
  const cached = uni.getStorageSync(STORAGE_KEY);
  if (cached && typeof cached === 'object') {
    applyConfig(cached);
  }
} catch (e) {}

/**
 * 从后端加载发行版配置（在 App.vue onLaunch 中调用）
 */
export async function loadAppConfig() {
  if (loaded) return;
  try {
    const data = await new Promise((resolve, reject) => {
      uni.request({
        url: BASE_URL + '/config/public',
        method: 'GET',
        timeout: 5000,
        success: (res) => resolve(res.data),
        fail: reject
      });
    });
    if (data && data.code === 0 && data.data) {
      applyConfig(data.data);
    }
  } catch (e) {
    console.warn('[appConfig] 加载发行版配置失败，回退本地缓存:', e && e.message);
  } finally {
    loaded = true;
  }
}

/**
 * 供非响应式/同步场景读取（如 useMembershipCheck 的同步拦截函数）
 */
export function isPersonalEdition() {
  return isPersonal.value;
}

export function showMembershipEntry() {
  return showMembership.value;
}