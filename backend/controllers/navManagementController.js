const pool = require('../config/mysql');
const { successResponse, errorResponse } = require('../utils/response');

// Subject Management
const getNavSubjects = async (req, res) => {
  try {
    // 尝试添加 is_public 字段（如果不存在）
    try {
      await pool.query('ALTER TABLE nav_subjects ADD COLUMN is_public TINYINT DEFAULT 1');
    } catch (e) {
      // 字段已存在，忽略错误
    }
    
    const [rows] = await pool.query('SELECT * FROM nav_subjects ORDER BY sort ASC, id ASC');
    res.json(successResponse(rows));
  } catch (error) {
    console.error('getNavSubjects error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const createNavSubject = async (req, res) => {
  try {
    const { name, subject_code, description, page_path, sort, exam_type_id = 1, icon, text_icon, color, category_type, is_public = 1 } = req.body;
    
    // 尝试添加 is_public 字段（如果不存在）
    try {
      await pool.query('ALTER TABLE nav_subjects ADD COLUMN is_public TINYINT DEFAULT 1');
    } catch (e) {
      // 字段已存在，忽略错误
    }
    
    const [result] = await pool.query(
      'INSERT INTO nav_subjects (name, subject_code, description, page_path, sort, exam_type_id, icon, text_icon, color, category_type, is_public, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
      [name, subject_code, description, page_path, sort || 0, exam_type_id, icon || 'books', text_icon, color || '#ffffff', category_type || 'public', is_public]
    );
    
    // 如果是公共题库，同时在 public_categories 中创建一级分类
    if (is_public && subject_code) {
      try {
        // 检查是否已存在
        const [existing] = await pool.query('SELECT id FROM public_categories WHERE subject = ? AND level = 1', [subject_code]);
        if (existing.length === 0) {
          await pool.query(
            'INSERT INTO public_categories (name, subject, level, sort) VALUES (?, ?, 1, ?)',
            [name, subject_code, sort || 0]
          );
        }
      } catch (e) {
        console.error('创建 public_categories 分类失败:', e);
      }
    }
    
    res.json(successResponse({ id: result.insertId }));
  } catch (error) {
    console.error('createNavSubject error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const updateNavSubject = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, subject_code, description, page_path, sort, status, exam_type_id, icon, text_icon, color, category_type, is_public } = req.body;
    
    // 先获取旧的 subject_code
    const [oldSubjects] = await pool.query('SELECT subject_code FROM nav_subjects WHERE id = ?', [id]);
    const oldSubjectCode = oldSubjects.length > 0 ? oldSubjects[0].subject_code : null;
    
    await pool.query(
      'UPDATE nav_subjects SET name = ?, subject_code = ?, description = ?, page_path = ?, sort = ?, status = ?, exam_type_id = ?, icon = ?, text_icon = ?, color = ?, category_type = ? WHERE id = ?',
      [name, subject_code, description, page_path, sort, status, exam_type_id, icon, text_icon, color, category_type, id]
    );
    
    // 同步更新 public_categories 中的一级分类
    if (is_public && subject_code) {
      try {
        // 如果 subject_code 改变了，需要更新
        if (oldSubjectCode && oldSubjectCode !== subject_code) {
          // 更新旧的分类的 subject
          await pool.query('UPDATE public_categories SET subject = ? WHERE subject = ? AND level = 1', [subject_code, oldSubjectCode]);
        }
        
        // 检查是否已存在该 subject 的一级分类
        const [existing] = await pool.query('SELECT id FROM public_categories WHERE subject = ? AND level = 1', [subject_code]);
        if (existing.length > 0) {
          // 更新现有分类
          await pool.query('UPDATE public_categories SET name = ?, sort = ? WHERE id = ?', [name, sort || 0, existing[0].id]);
        } else {
          // 创建新分类
          await pool.query(
            'INSERT INTO public_categories (name, subject, level, sort) VALUES (?, ?, 1, ?)',
            [name, subject_code, sort || 0]
          );
        }
      } catch (e) {
        console.error('同步更新 public_categories 失败:', e);
      }
    }
    
    res.json(successResponse({}));
  } catch (error) {
    console.error('updateNavSubject error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const deleteNavSubject = async (req, res) => {
  try {
    const { id } = req.params;
    // Transaction to delete subject and its categories
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('DELETE FROM nav_categories WHERE subject_id = ?', [id]);
      await connection.query('DELETE FROM nav_subjects WHERE id = ?', [id]);
      await connection.commit();
      res.json(successResponse({}));
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('deleteNavSubject error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// Category Management
const getNavCategories = async (req, res) => {
  try {
    const subjectId = req.query.subjectId || req.query.subject_id;
    if (!subjectId) {
      return res.json(successResponse([]));
    }

    // 尝试添加 is_public 字段（如果不存在）
    try {
      await pool.query('ALTER TABLE nav_subjects ADD COLUMN is_public TINYINT DEFAULT 1');
    } catch (e) {
      // 字段已存在，忽略错误
    }

    // 1. 先检查科目是否存在以及是否有 subject_code 和 is_public
    const [subjects] = await pool.query('SELECT id, subject_code, is_public FROM nav_subjects WHERE id = ?', [subjectId]);
    if (subjects.length === 0) {
      return res.json(successResponse([]));
    }

    const subject = subjects[0];
    let categories = [];

    // 2. 如果科目有 subject_code，从 public_categories 获取二级类目（公共题库分类）及其三级子分类
    if (subject.subject_code) {
      // 获取二级分类
      const [publicCats] = await pool.query(
        'SELECT id, name, "" as description, "" as page_path, sort, COALESCE(is_public, 1) as is_public FROM public_categories WHERE subject = ? AND level = 2 ORDER BY sort ASC, id ASC',
        [subject.subject_code]
      );
      
      // 获取三级分类
      const secondLevelIds = publicCats.map(c => c.id);
      let thirdLevelCats = [];
      if (secondLevelIds.length > 0) {
        const placeholders = secondLevelIds.map(() => '?').join(',');
        const [thirdCats] = await pool.query(
          `SELECT id, name, parentId, "" as description, "" as page_path, sort, COALESCE(is_public, 1) as is_public FROM public_categories WHERE subject = ? AND level = 3 AND parentId IN (${placeholders}) ORDER BY sort ASC, id ASC`,
          [subject.subject_code, ...secondLevelIds]
        );
        thirdLevelCats = thirdCats;
      }

      // 批量获取二级和三级分类的书籍数量
      const allSecondIds = publicCats.map(c => c.id);
      const allThirdIds = thirdLevelCats.map(c => c.id);
      
      const secondBookCountMap = {};
      const thirdBookCountMap = {};
      
      if (allSecondIds.length > 0) {
        const placeholders = allSecondIds.map(() => '?').join(',');
        const [secondCounts] = await pool.query(
          `SELECT second_category_id as cat_id, COUNT(*) as book_count FROM public_books WHERE second_category_id IN (${placeholders}) GROUP BY second_category_id`,
          allSecondIds
        );
        secondCounts.forEach(r => { secondBookCountMap[r.cat_id] = r.book_count; });
      }
      
      if (allThirdIds.length > 0) {
        const placeholders = allThirdIds.map(() => '?').join(',');
        const [thirdCounts] = await pool.query(
          `SELECT third_category_id as cat_id, COUNT(*) as book_count FROM public_books WHERE third_category_id IN (${placeholders}) GROUP BY third_category_id`,
          allThirdIds
        );
        thirdCounts.forEach(r => { thirdBookCountMap[r.cat_id] = r.book_count; });
      }
      
      const formattedPublicCats = publicCats.map(cat => {
        // 找到该二级分类下的三级分类
        const children = thirdLevelCats
          .filter(tc => tc.parentId === cat.id)
          .map(tc => ({
            ...tc,
            id: `public_${tc.id}`,
            parentId: `public_${tc.parentId}`,
            source: 'public',
            level: 3,
            is_public: 1,
            bookCount: thirdBookCountMap[tc.id] || 0,
            children: []
          }));
        return {
          ...cat,
          id: `public_${cat.id}`,
          rawId: cat.id,
          source: 'public',
          level: 2,
          is_public: 1,
          bookCount: secondBookCountMap[cat.id] || 0,
          children
        };
      });
      categories = [...categories, ...formattedPublicCats];
    }

    // 3. 从 nav_categories 获取子项（非公共题库分类）
    const [navCats] = await pool.query(
      'SELECT id, name, description, page_path, sort, status FROM nav_categories WHERE subject_id = ? AND (status = 1 OR status IS NULL) ORDER BY sort ASC, id ASC',
      [subjectId]
    );
    const formattedNavCats = navCats.map(cat => ({
      ...cat,
      is_public: 0,  // nav_categories 表中的分类一定是非公共题库
      source: 'nav',
      level: 2,
      bookCount: 0,
      children: []
    }));

    categories = [...categories, ...formattedNavCats];

    // 4. 按 sort 统一排序，公共和非公共混排
    categories.sort((a, b) => {
      // 先按 sort 排序
      if ((a.sort || 0) !== (b.sort || 0)) {
        return (a.sort || 0) - (b.sort || 0);
      }
      // sort 相同时，公共的排在前面
      if (a.is_public !== b.is_public) {
        return a.is_public ? -1 : 1;
      }
      return 0;
    });
    
    res.json(successResponse(categories));
  } catch (error) {
    console.error('getNavCategories error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const createNavCategory = async (req, res) => {
  try {
    const { subject_id, name, description, page_path, sort } = req.body;
    const [result] = await pool.query(
      'INSERT INTO nav_categories (subject_id, name, description, page_path, sort, status) VALUES (?, ?, ?, ?, ?, 1)',
      [subject_id, name, description, page_path, sort || 0]
    );
    res.json(successResponse({ id: result.insertId }));
  } catch (error) {
    console.error('createNavCategory error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const updateNavCategory = async (req, res) => {
  try {
    let { id } = req.params;
    const { name, description, page_path, sort, status, subject_id } = req.body;
    
    // 兼容可能带有的前缀（虽然 nav_categories 通常不带）
    if (typeof id === 'string' && id.startsWith('nav_')) {
      id = id.replace('nav_', '');
    }
    
    console.log('Updating nav category, id:', id, 'subject_id:', subject_id);
    // 确保 status 不会因为前端未传而变为 NULL
    const finalStatus = (status === undefined || status === null) ? 1 : status;
    await pool.query(
      'UPDATE nav_categories SET name = ?, description = ?, page_path = ?, sort = ?, status = ?, subject_id = ? WHERE id = ?',
      [name, description, page_path, sort, finalStatus, subject_id, id]
    );
    res.json(successResponse({}));
  } catch (error) {
    console.error('updateNavCategory error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const deleteNavCategory = async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM nav_categories WHERE id = ?', [id]);
    res.json(successResponse({}));
  } catch (error) {
    console.error('deleteNavCategory error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// Public Category Management (Allow editing names and sorting of public categories)
const createPublicCategory = async (req, res) => {
  try {
    const { name, level, parentId, subject, sort } = req.body;
    const [result] = await pool.query(
      'INSERT INTO public_categories (name, level, parentId, subject, sort) VALUES (?, ?, ?, ?, ?)',
      [name, level || 1, parentId || 0, subject, sort || 0]
    );
    res.json(successResponse({ id: result.insertId }));
  } catch (error) {
    console.error('createPublicCategory error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

const updatePublicCategory = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    let { id } = req.params;
    const { name, sort, subject, subject_id } = req.body;
    
    // Handle prefixed ID
    if (typeof id === 'string' && id.startsWith('public_')) {
      id = id.replace('public_', '');
    }
    
    // 获取当前分类信息，判断是二级还是三级
    const [catRows] = await connection.query('SELECT id, name, level, parentId, subject FROM public_categories WHERE id = ?', [id]);
    if (catRows.length === 0) {
      return res.status(404).json(errorResponse('分类不存在'));
    }
    const oldCat = catRows[0];
    
    // 确定 subject_code
    let subjectCode = subject || oldCat.subject;
    if (subject_id) {
      const [subjects] = await connection.query('SELECT subject_code FROM nav_subjects WHERE id = ?', [subject_id]);
      if (subjects.length > 0) {
        subjectCode = subjects[0].subject_code;
      }
    }

    await connection.beginTransaction();

    // 更新分类本身
    await connection.query(
      'UPDATE public_categories SET name = ?, sort = ?, subject = ? WHERE id = ?',
      [name, sort || 0, subjectCode, id]
    );

    if (oldCat.level === 2) {
      // 二级分类更新：同步更新子分类和书籍
      // 1. 同步更新三级子分类的科目
      await connection.query(
        'UPDATE public_categories SET subject = ? WHERE parentId = ? AND level = 3',
        [subjectCode, id]
      );
      // 2. 同步更新关联书籍的 subject
      await connection.query(
        'UPDATE public_books SET subject = ? WHERE second_category_id = ?',
        [subjectCode, id]
      );
    } else if (oldCat.level === 3) {
      // 三级分类更新：同步更新关联书籍的 subject
      await connection.query(
        'UPDATE public_books SET subject = ? WHERE third_category_id = ?',
        [subjectCode, id]
      );
    }

    await connection.commit();
    res.json(successResponse({}));
  } catch (error) {
    await connection.rollback();
    console.error('updatePublicCategory error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  } finally {
    connection.release();
  }
};

const deletePublicCategory = async (req, res) => {
  try {
    let { id } = req.params;
    const { cascade } = req.query; // cascade=true 时级联删除子分类
    
    // Handle prefixed ID
    if (typeof id === 'string' && id.startsWith('public_')) {
      id = id.replace('public_', '');
    }
    
    // 获取当前分类信息
    const [catRows] = await pool.query('SELECT id, name, level FROM public_categories WHERE id = ?', [id]);
    if (catRows.length === 0) {
      return res.status(404).json(errorResponse('分类不存在'));
    }
    const catInfo = catRows[0];
    
    // 检查是否有书籍关联到该分类（作为二级分类或三级分类）
    let allBooks = [];
    if (catInfo.level === 2) {
      // 二级分类：检查直接关联的书籍，以及三级子分类下的书籍
      const [booksUnderSecond] = await pool.query(
        'SELECT id, COALESCE(title, name) as display_name FROM public_books WHERE second_category_id = ?',
        [id]
      );
      const [booksUnderThird] = await pool.query(
        `SELECT id, COALESCE(title, name) as display_name FROM public_books 
         WHERE third_category_id IN (SELECT id FROM public_categories WHERE parentId = ? AND level = 3)`,
        [id]
      );
      allBooks = [...booksUnderSecond, ...booksUnderThird];
    } else if (catInfo.level === 3) {
      // 三级分类：检查关联的书籍
      const [booksUnderThird] = await pool.query(
        'SELECT id, COALESCE(title, name) as display_name FROM public_books WHERE third_category_id = ?',
        [id]
      );
      allBooks = booksUnderThird;
    }
    
    if (allBooks.length > 0) {
      const bookNames = allBooks.slice(0, 5).map(b => b.display_name || b.name || `书籍#${b.id}`).join('、');
      const extraInfo = allBooks.length > 5 ? `等共 ${allBooks.length} 个` : `${allBooks.length} 个`;
      return res.status(400).json(errorResponse(
        `该分类下有${extraInfo}关联书籍（${bookNames}），请先移除或重新分配这些书籍后再删除`
      ));
    }
    
    // 检查是否有子分类（仅二级分类需要检查）
    if (catInfo.level === 2) {
      const [children] = await pool.query(
        'SELECT id, name FROM public_categories WHERE parentId = ? AND level = 3',
        [id]
      );
      if (children.length > 0) {
        if (cascade === 'true') {
          // 级联删除：先检查子分类下是否有书籍
          const childIds = children.map(c => c.id);
          const placeholders = childIds.map(() => '?').join(',');
          const [childBooks] = await pool.query(
            `SELECT id, COALESCE(title, name) as display_name FROM public_books WHERE third_category_id IN (${placeholders})`,
            childIds
          );
          if (childBooks.length > 0) {
            return res.status(400).json(errorResponse(
              `子分类下有 ${childBooks.length} 本关联书籍，请先移除这些书籍`
            ));
          }
          // 删除所有子分类
          await pool.query(
            `DELETE FROM public_categories WHERE parentId = ? AND level = 3`,
            [id]
          );
        } else {
          const childNames = children.map(c => c.name).join('、');
          return res.status(400).json(errorResponse(
            `该分类下有 ${children.length} 个子分类（${childNames}），请先删除子分类`
          ));
        }
      }
    }
    
    await pool.query('DELETE FROM public_categories WHERE id = ?', [id]);
    res.json(successResponse({}));
  } catch (error) {
    console.error('deletePublicCategory error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

module.exports = {
  getNavSubjects,
  createNavSubject,
  updateNavSubject,
  deleteNavSubject,
  getNavCategories,
  createNavCategory,
  updateNavCategory,
  deleteNavCategory,
  createPublicCategory,
  updatePublicCategory,
  deletePublicCategory
};
