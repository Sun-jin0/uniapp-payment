const pool = require('../config/mysql');

class PublicCategory {
  static async create(data) {
    const [result] = await pool.query(
      'INSERT INTO public_categories (name, level, parentId, subject, sort) VALUES (?, ?, ?, ?, ?)',
      [data.name, data.level, data.parentId || 0, data.subject, data.sort || 0]
    );
    return { id: result.insertId, ...data };
  }

  static async find(query = {}) {
    let sql = 'SELECT * FROM public_categories WHERE 1=1';
    const params = [];
    if (query.subject) {
      sql += ' AND subject = ?';
      params.push(query.subject);
    }
    if (query.level) {
      sql += ' AND level = ?';
      params.push(query.level);
    }
    if (query.parentId !== undefined) {
      sql += ' AND parentId = ?';
      params.push(query.parentId);
    }
    if (query.name) {
      sql += ' AND name = ?';
      params.push(query.name);
    }
    sql += ' ORDER BY sort ASC, id ASC';
    const [rows] = await pool.query(sql, params);
    return rows;
  }

  static async findOne(query) {
    const rows = await this.find(query);
    return rows[0] || null;
  }

  static async getOrCreate(data) {
    // 先精确匹配（name + level + parentId + subject）
    let category = await this.findOne({
      name: data.name,
      level: data.level,
      parentId: data.parentId,
      subject: data.subject
    });
    if (category) return category;

    // 精确匹配未找到，尝试按 name + level + parentId 查找（忽略subject）
    // 如果找到了，更新其subject并返回
    category = await this.findOne({
      name: data.name,
      level: data.level,
      parentId: data.parentId
    });
    if (category) {
      if (data.subject && category.subject !== data.subject) {
        await pool.query('UPDATE public_categories SET subject = ? WHERE id = ?', [data.subject, category.id]);
        category.subject = data.subject;
      }
      return category;
    }

    // 完全不存在，创建新的
    category = await this.create(data);
    return category;
  }
}

module.exports = PublicCategory;
