const pool = require('../config/mysql');

// 确保表中有新增字段（只执行一次）
let bookColumnsEnsured = false;
async function ensureColumns() {
  if (bookColumnsEnsured) return;
  bookColumnsEnsured = true;
  try {
    const [cols] = await pool.query('DESC public_books');
    const existing = cols.map(c => c.Field);
    const columns = {
      tips: 'TEXT',
      time: 'INT DEFAULT 60',
      pass: 'INT DEFAULT 25',
      r_score: 'INT DEFAULT 1',
      m_score: 'INT DEFAULT 2',
      j_score: 'INT DEFAULT 0',
      f_score: 'INT DEFAULT 0',
      more_score: 'INT DEFAULT 0',
      number: 'INT DEFAULT 0',
      show_answer: 'INT DEFAULT 1',
      question_disorder: 'INT DEFAULT 0',
      multiple_score_mode: 'INT DEFAULT 1',
      multiple_miss: 'INT DEFAULT 0',
      fill_score_mode: 'INT DEFAULT 1',
      fill_miss: 'INT DEFAULT 0',
    };
    for (const [name, type] of Object.entries(columns)) {
      if (!existing.includes(name)) {
        try {
          await pool.query(`ALTER TABLE public_books ADD COLUMN ${name} ${type}`);
        } catch (e) { /* 忽略 */ }
      }
    }
  } catch (e) { /* 表可能不存在 */ }
}

class PublicBook {
  static async create(data) {
    await ensureColumns();
    const [result] = await pool.query(
      `INSERT INTO public_books 
      (title, short_name, type, subject, first_category_id, second_category_id, third_category_id, description, pic_url, status, sort, remark, tips, time, pass, r_score, m_score, j_score, f_score) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.title,
        data.short_name,
        data.type,
        data.subject,
        data.first_category_id,
        data.second_category_id,
        data.third_category_id,
        data.description,
        data.pic_url,
        data.status !== undefined ? data.status : 1,
        data.sort || 0,
        data.remark,
        data.tips || '',
        data.time || 60,
        data.pass || 25,
        data.r_score || 1,
        data.m_score || 2,
        data.j_score || 0,
        data.f_score || 0
      ]
    );
    return { id: result.insertId, ...data };
  }

  static async find(query = {}) {
    let sql = 'SELECT * FROM public_books WHERE 1=1';
    const params = [];
    if (query.subject) {
      sql += ' AND subject = ?';
      params.push(query.subject);
    }
    if (query.type) {
      sql += ' AND type = ?';
      params.push(query.type);
    }
    if (query.status !== undefined) {
      sql += ' AND status = ?';
      params.push(query.status);
    }
    if (query.first_category_id) {
      sql += ' AND first_category_id = ?';
      params.push(query.first_category_id);
    }
    sql += ' ORDER BY sort ASC, createdAt DESC';
    const [rows] = await pool.query(sql, params);
    return rows;
  }

  static async findById(id) {
    const [rows] = await pool.query('SELECT * FROM public_books WHERE id = ?', [id]);
    return rows[0] || null;
  }
}

module.exports = PublicBook;
