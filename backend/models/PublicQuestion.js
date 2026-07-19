const pool = require('../config/mysql');

// 确保表中有必要字段（只执行一次）
let questionColumnsEnsured = false;
async function ensureColumns() {
  if (questionColumnsEnsured) return;
  questionColumnsEnsured = true;
  try {
    const [cols] = await pool.query('DESC public_questions');
    const existing = cols.map(c => c.Field);
    const columns = {
      chapterId: 'INT',
      title_richtext: 'TEXT',
      answer_richtext: 'TEXT',
      explanation: 'TEXT',
      original_book_number: 'VARCHAR(100)',
      original_book_title_page: 'VARCHAR(100)',
      original_book_comment_page: 'VARCHAR(100)',
      media: 'TEXT',
      media_type: 'INT DEFAULT 1',
      isKnowledgeCard: 'TINYINT DEFAULT 0',
      mnemonic: 'TEXT',
      answers_correct_number: 'INT DEFAULT 0',
      answers_number: 'INT DEFAULT 0',
      answer_accuracy: 'DECIMAL(5,2) DEFAULT 0',
      question_source: 'INT DEFAULT 0',
      eid: 'INT',
      cid: 'INT',
      option_type: 'INT DEFAULT 1',
      media_style_width: 'VARCHAR(50) DEFAULT "100%"',
      comments_img: 'TEXT',
      title_text_format: 'INT DEFAULT 1',
      answer_text_format: 'INT DEFAULT 1',
      year: 'VARCHAR(20)',
    };
    for (const [name, type] of Object.entries(columns)) {
      if (!existing.includes(name)) {
        try {
          await pool.query(`ALTER TABLE public_questions ADD COLUMN ${name} ${type}`);
        } catch (e) { /* 忽略 */ }
      }
    }
  } catch (e) { /* 表可能不存在 */ }
}

class PublicQuestion {
  static async create(data) {
    const [result] = await pool.query(
      `INSERT INTO public_questions 
      (bookId, chapterId, title, title_richtext, type, options, answer, answer_richtext, explanation, difficulty, original_book_number, original_book_title_page, original_book_comment_page, media, media_type, isKnowledgeCard, mnemonic, sort, answers_correct_number, answers_number, answer_accuracy, question_source, eid, cid, option_type, media_style_width, comments_img, title_text_format, answer_text_format, year) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.bookId,
        data.chapterId || null,
        data.title,
        data.title_richtext || '',
        data.type || 1,
        data.options ? JSON.stringify(data.options) : null,
        data.answer || '',
        data.answer_richtext || '',
        data.explanation || '',
        data.difficulty || 3,
        data.original_book_number || '',
        data.original_book_title_page || '',
        data.original_book_comment_page || '',
        data.media || '',
        data.media_type || 1,
        data.isKnowledgeCard || false,
        data.mnemonic || '',
        data.sort || 0,
        data.answers_correct_number || 0,
        data.answers_number || 0,
        data.answer_accuracy || 0,
        data.question_source || 0,
        data.eid || null,
        data.cid || null,
        data.option_type || 1,
        data.media_style_width || '100%',
        data.comments_img || '',
        data.title_text_format || 1,
        data.answer_text_format || 1,
        data.year || null
      ]
    );
    return { id: result.insertId, ...data };
  }

  static async findByBookId(bookId) {
    const [rows] = await pool.query(`
      SELECT q.*, s.averageScore, s.totalAttempts 
      FROM public_questions q
      LEFT JOIN public_question_stats s ON q.id = s.questionId
      WHERE q.bookId = ? 
      ORDER BY q.sort ASC, q.id ASC
    `, [bookId]);
    return rows.map(row => {
      let options = row.options;
      if (typeof options === 'string') {
        try {
          options = JSON.parse(options);
        } catch (e) {
          console.error('JSON parse error for options:', options);
          options = null;
        }
      }
      return {
        ...row,
        options
      };
    });
  }

  static async bulkCreate(questions) {
    if (!questions || questions.length === 0) return [];
    await ensureColumns();
    
    const values = questions.map(q => [
      q.bookId,
      q.chapterId || null,
      q.title,
      q.title_richtext || '',
      q.type || 1,
      q.options ? JSON.stringify(q.options) : null,
      q.answer || '',
      q.answer_richtext || '',
      q.explanation || '',
      q.difficulty || 3,
      q.original_book_number || '',
      q.original_book_title_page || '',
      q.original_book_comment_page || '',
      q.media || '',
      q.media_type || 1,
      q.isKnowledgeCard || false,
      q.mnemonic || '',
      q.sort || 0,
      q.answers_correct_number || 0,
      q.answers_number || 0,
      q.answer_accuracy || 0,
      q.question_source || 0,
      q.eid || null,
      q.cid || null,
      q.option_type || 1,
      q.media_style_width || '100%',
      q.comments_img || '',
      q.title_text_format || 1,
      q.answer_text_format || 1,
      q.year || null
    ]);

    const [result] = await pool.query(
      `INSERT INTO public_questions 
      (bookId, chapterId, title, title_richtext, type, options, answer, answer_richtext, explanation, difficulty, original_book_number, original_book_title_page, original_book_comment_page, media, media_type, isKnowledgeCard, mnemonic, sort, answers_correct_number, answers_number, answer_accuracy, question_source, eid, cid, option_type, media_style_width, comments_img, title_text_format, answer_text_format, year) 
      VALUES ?`,
      [values]
    );
    return result;
  }

  /**
   * 分批插入，避免超出MySQL max_allowed_packet限制
   */
  static async bulkCreateBatched(questions, batchSize = 200) {
    if (!questions || questions.length === 0) return { affectedRows: 0 };
    await ensureColumns();
    
    let totalAffected = 0;
    for (let i = 0; i < questions.length; i += batchSize) {
      const batch = questions.slice(i, i + batchSize);
      const values = batch.map(q => [
        q.bookId,
        q.chapterId || null,
        q.title,
        q.title_richtext || '',
        q.type || 1,
        q.options ? JSON.stringify(q.options) : null,
        q.answer || '',
        q.answer_richtext || '',
        q.explanation || '',
        q.difficulty || 3,
        q.original_book_number || '',
        q.original_book_title_page || '',
        q.original_book_comment_page || '',
        q.media || '',
        q.media_type || 1,
        q.isKnowledgeCard || false,
        q.mnemonic || '',
        q.sort || 0,
        q.answers_correct_number || 0,
        q.answers_number || 0,
        q.answer_accuracy || 0,
        q.question_source || 0,
        q.eid || null,
        q.cid || null,
        q.option_type || 1,
        q.media_style_width || '100%',
        q.comments_img || '',
        q.title_text_format || 1,
        q.answer_text_format || 1,
        q.year || null
      ]);

      const [result] = await pool.query(
        `INSERT INTO public_questions 
        (bookId, chapterId, title, title_richtext, type, options, answer, answer_richtext, explanation, difficulty, original_book_number, original_book_title_page, original_book_comment_page, media, media_type, isKnowledgeCard, mnemonic, sort, answers_correct_number, answers_number, answer_accuracy, question_source, eid, cid, option_type, media_style_width, comments_img, title_text_format, answer_text_format, year) 
        VALUES ?`,
        [values]
      );
      totalAffected += result.affectedRows;
    }
    return { affectedRows: totalAffected };
  }
}

module.exports = PublicQuestion;
