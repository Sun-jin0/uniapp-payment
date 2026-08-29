const AppConfig = require('../models/AppConfig');
const pool = require('../config/mysql');
const { clearConfigCache } = require('../utils/ossUpload');
const { getFeatures, updateFeatures, FEATURE_META, DEFAULTS, PERSONAL_OVERRIDES, DEFAULT_ORDER } = require('../config/features');
const { EDITION, IS_PERSONAL } = require('../config/edition');

// 获取功能开关配置（含元信息 + 置顶标记 + 排序，供管理后台展示）
exports.getFeatureConfigs = async (req, res) => {
  try {
    const features = await getFeatures(true);
    // 按 group 分组，菜单组按 order 排序，其余按 FEATURE_META 定义顺序
    const groups = {
      menu: [],
      fixed: [],
      math: []
    };
    const menuOrderIndex = {};
    ((features.order && features.order.menu) || DEFAULT_ORDER.menu).forEach((k, i) => { menuOrderIndex[k] = i; });
    const mathOrderIndex = {};
    ((features.order && features.order.math) || DEFAULT_ORDER.math).forEach((k, i) => { mathOrderIndex[k] = i; });

    const makeItem = (key) => ({
      key,
      label: FEATURE_META[key].label,
      group: FEATURE_META[key].group,
      description: FEATURE_META[key].description,
      enabled: features.enabled[key] !== false,
      pinned: !!features.pinned[key],
      defaultValue: DEFAULTS[key],
      // 个人版硬性覆盖的项标记为 locked，前端禁用该开关
      locked: IS_PERSONAL && PERSONAL_OVERRIDES[key] !== undefined
    });

    for (const key of Object.keys(FEATURE_META)) {
      const group = FEATURE_META[key].group || 'menu';
      groups[group].push(makeItem(key));
    }
    // menu / math 组按 order 排序；fixed 保持定义顺序
    groups.menu.sort((a, b) => (menuOrderIndex[a.key] ?? 999) - (menuOrderIndex[b.key] ?? 999));
    groups.math.sort((a, b) => (mathOrderIndex[a.key] ?? 999) - (mathOrderIndex[b.key] ?? 999));

    res.json({
      code: 0,
      data: {
        edition: EDITION,
        isPersonal: IS_PERSONAL,
        groups,
        features: [...groups.menu, ...groups.fixed, ...groups.math],
        order: features.order || DEFAULT_ORDER
      }
    });
  } catch (error) {
    console.error('Get feature configs error:', error);
    res.status(500).json({ code: 1, message: '获取功能开关配置失败' });
  }
};

// 更新功能开关配置
exports.updateFeatureConfigs = async (req, res) => {
  try {
    const { enabled, pinned, order } = req.body || {};

    // 兼容旧格式：直接传 { name: bool } 时按 enabled 处理
    let enabledMap = enabled;
    let pinnedMap = pinned;
    let orderMap = order;
    if (enabledMap === undefined && pinnedMap === undefined && orderMap === undefined) {
      // 若 body 本身即 flat map（旧前端），取值全部当作 enabled
      enabledMap = Object.keys(req.body).length ? req.body : undefined;
    }
    if (!enabledMap && !pinnedMap && !orderMap) {
      return res.status(400).json({ code: 1, message: '参数格式错误' });
    }

    await updateFeatures({ enabled: enabledMap, pinned: pinnedMap, order: orderMap });
    const updated = await getFeatures(true);
    res.json({
      code: 0,
      data: updated,
      message: '保存成功'
    });
  } catch (error) {
    console.error('Update feature configs error:', error);
    res.status(500).json({ code: 1, message: '保存功能开关配置失败' });
  }
};

exports.getPublicConfig = async (req, res) => {
  try {
    const config = await AppConfig.getCountdownConfig();
    res.json({
      code: 0,
      data: config
    });
  } catch (error) {
    console.error('Get public config error:', error);
    res.status(500).json({
      code: 1,
      message: '获取配置失败'
    });
  }
};

exports.getAdminConfigs = async (req, res) => {
  try {
    const configs = await AppConfig.findAll();
    res.json({
      code: 0,
      data: configs
    });
  } catch (error) {
    console.error('Get admin configs error:', error);
    res.status(500).json({
      code: 1,
      message: '获取配置列表失败'
    });
  }
};

exports.updateConfig = async (req, res) => {
  try {
    const { key, value, description } = req.body;
    if (!key) {
      return res.status(400).json({
        code: 1,
        message: '配置键名不能为空'
      });
    }
    
    const config = await AppConfig.update(key, value, description);
    // 如果更新的是OSS配置，清除缓存让下次上传使用新配置
    if (key.startsWith('oss_')) {
      clearConfigCache();
    }
    res.json({
      code: 0,
      data: config,
      message: '更新成功'
    });
  } catch (error) {
    console.error('Update config error:', error);
    res.status(500).json({
      code: 1,
      message: '更新配置失败'
    });
  }
};

exports.getSystemConfigs = async (req, res) => {
  try {
    // 获取所有以 oss_、wx_、frontend_ 开头的系统配置
    const [rows] = await pool.query(
      "SELECT * FROM app_configs WHERE config_key LIKE 'oss_%' OR config_key LIKE 'wx_%' OR config_key LIKE 'frontend_%'"
    );
    res.json({
      code: 0,
      data: rows
    });
  } catch (error) {
    console.error('Get system configs error:', error);
    res.status(500).json({
      code: 1,
      message: '获取系统配置失败'
    });
  }
};

const fs = require('fs');
const path = require('path');

exports.uploadCert = async (req, res) => {
  console.log('[uploadCert] 收到上传请求:', {
    file: req.file,
    body: req.body,
    filename: req.body?.filename,
    configKey: req.body?.configKey
  });
  
  try {
    if (!req.file) {
      console.log('[uploadCert] 错误: 没有收到文件');
      return res.status(400).json({ code: 1, message: '请选择文件' });
    }

    const certDir = path.join(__dirname, '..', 'certs');
    console.log('[uploadCert] certDir:', certDir);
    
    if (!fs.existsSync(certDir)) {
      console.log('[uploadCert] 创建certs目录');
      fs.mkdirSync(certDir, { recursive: true });
    }

    const filename = req.body.filename || req.file.originalname;
    const destPath = path.join(certDir, filename);
    console.log('[uploadCert] 移动文件:', req.file.path, '->', destPath);

    // 移动文件到certs目录
    fs.renameSync(req.file.path, destPath);

    // 更新数据库中的路径配置
    const configKey = req.body.configKey;
    if (configKey) {
      const certRelativePath = `certs/${filename}`;
      await AppConfig.update(configKey, certRelativePath, configKey === 'wx_pay_cert_path' ? '微信支付证书路径' : '微信支付私钥路径');
      console.log('[uploadCert] 数据库配置已更新:', configKey, certRelativePath);
    }

    console.log('[uploadCert] 上传成功');
    res.json({
      code: 0,
      message: '证书上传成功',
      data: { path: `certs/${filename}` }
    });
  } catch (error) {
    console.error('[uploadCert] 上传失败:', error);
    res.status(500).json({ code: 1, message: '证书上传失败: ' + error.message });
  }
};
