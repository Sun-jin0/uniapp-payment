const pool = require('../config/mysql');

/**
 * 首页卡片表迁移脚本
 * 为 homepage_cards 表添加 nav_category_id 字段，用于关联导航管理中的子项ID
 *
 * 用法: node scripts/migrate_homepage_cards.js
 */
async function migrateHomepageCards() {
  try {
    // 检查 homepage_cards 表是否存在
    const [tables] = await pool.query(
      "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'homepage_cards'"
    );
    if (tables.length === 0) {
      console.error('✗ homepage_cards 表不存在，请先创建该表');
      process.exit(1);
    }

    // 检查 nav_category_id 字段是否已存在
    const [columns] = await pool.query(`
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_NAME = 'homepage_cards' AND COLUMN_NAME = 'nav_category_id'
    `);

    if (columns.length === 0) {
      await pool.query(`
        ALTER TABLE homepage_cards
        ADD COLUMN nav_category_id VARCHAR(50) DEFAULT NULL COMMENT '关联导航管理子项ID（public_xxx 或 纯数字）'
      `);
      console.log('✓ homepage_cards 表添加 nav_category_id 字段成功');

      await pool.query(`
        ALTER TABLE homepage_cards
        ADD INDEX idx_nav_category_id (nav_category_id)
      `);
      console.log('✓ 添加 nav_category_id 索引成功');
    } else {
      console.log('✓ nav_category_id 字段已存在，无需迁移');
    }

    console.log('\n首页卡片表迁移完成！');
    process.exit(0);
  } catch (error) {
    console.error('迁移失败:', error);
    process.exit(1);
  }
}

migrateHomepageCards();
