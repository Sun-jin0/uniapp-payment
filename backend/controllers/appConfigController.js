const AppConfig = require('../models/AppConfig');
const pool = require('../config/mysql');
const { clearConfigCache } = require('../utils/ossUpload');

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
