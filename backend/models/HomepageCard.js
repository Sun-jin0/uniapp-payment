const pool = require('../config/mysql');

// 自动检测并添加缺失字段（仅执行一次）
let columnsEnsured = false;
async function ensureColumns() {
  if (columnsEnsured) return;
  columnsEnsured = true;
  try {
    const [cols] = await pool.query('DESC homepage_cards');
    const existing = cols.map(c => c.Field);
    const columns = {
      nav_category_id: 'VARCHAR(50) DEFAULT NULL COMMENT "关联导航管理子项ID"',
    };
    for (const [name, type] of Object.entries(columns)) {
      if (!existing.includes(name)) {
        try {
          await pool.query(`ALTER TABLE homepage_cards ADD COLUMN ${name} ${type}`);
          console.log(`✓ homepage_cards 表添加 ${name} 字段成功`);
        } catch (e) { /* 字段已存在，忽略 */ }
      }
    }
  } catch (e) { /* 表可能不存在 */ }
}

// 模块加载时异步执行一次迁移
ensureColumns();

class HomepageCard {
  static async findAll() {
    const [rows] = await pool.query(
      'SELECT * FROM homepage_cards WHERE is_active = 1 ORDER BY category DESC, sort_order ASC'
    );
    return rows;
  }

  static async findByCategory(category) {
    const [rows] = await pool.query(
      'SELECT * FROM homepage_cards WHERE is_active = 1 AND category = ? ORDER BY sort_order ASC',
      [category]
    );
    return rows;
  }

  static async findAllAdmin() {
    const [rows] = await pool.query(
      'SELECT * FROM homepage_cards ORDER BY category DESC, sort_order ASC'
    );
    return rows;
  }

  static async create(data) {
    const { title, category, description, icon, text_icon, color, url, image_url, height, sort_order, is_active, is_tab, nav_category_id } = data;
    const [result] = await pool.query(
      'INSERT INTO homepage_cards (title, category, description, icon, text_icon, color, url, image_url, height, sort_order, is_active, is_tab, nav_category_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [title, category || 'public', description, icon, text_icon, color, url, image_url, height || 100, sort_order || 0, is_active ?? 1, is_tab ?? 0, nav_category_id || null]
    );
    return result.insertId;
  }

  static async update(id, data) {
    const fields = [];
    const values = [];
    
    // 只更新提供的字段
    const allowedFields = ['title', 'category', 'description', 'icon', 'text_icon', 'color', 'url', 'image_url', 'height', 'sort_order', 'is_active', 'is_tab', 'nav_category_id'];
    
    for (const field of allowedFields) {
      if (data[field] !== undefined) {
        fields.push(`${field} = ?`);
        values.push(data[field]);
      }
    }
    
    if (fields.length === 0) {
      return true; // 没有要更新的字段
    }
    
    values.push(id);
    const sql = `UPDATE homepage_cards SET ${fields.join(', ')} WHERE id = ?`;
    await pool.query(sql, values);
    return true;
  }

  static async delete(id) {
    await pool.query('DELETE FROM homepage_cards WHERE id = ?', [id]);
    return true;
  }

  static async updateSortOrder(id, sort_order) {
    await pool.query('UPDATE homepage_cards SET sort_order = ? WHERE id = ?', [sort_order, id]);
    return true;
  }
}

module.exports = HomepageCard;
