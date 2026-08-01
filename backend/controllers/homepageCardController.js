const HomepageCard = require('../models/HomepageCard');
const pool = require('../config/mysql');
const { successResponse, errorResponse } = require('../utils/response');

/**
 * 根据 nav_category_id 动态解析跳转 url
 * nav_category_id 格式:
 *   - "public_{id}"  => public_categories 表的二级/三级分类
 *   - "{数字}"       => nav_categories 表的自建分类
 */
async function resolveNavCategoryUrl(navCategoryId) {
  if (!navCategoryId) return null;

  if (String(navCategoryId).startsWith('public_')) {
    // 公共分类
    const rawId = parseInt(String(navCategoryId).replace('public_', ''));
    if (isNaN(rawId)) return null;

    const [rows] = await pool.query(
      'SELECT id, name, subject, level, parentId FROM public_categories WHERE id = ? LIMIT 1',
      [rawId]
    );
    if (rows.length === 0) return null;

    const cat = rows[0];
    // 二级分类：跳转到书籍列表页，按 categoryId 过滤
    if (cat.level === 2) {
      return `/pages/public/public-book-list?subject=${cat.subject}&categoryId=${cat.id}&title=${encodeURIComponent(cat.name)}`;
    }
    // 三级分类：跳转到书籍列表页，按 level=3 的 categoryId 过滤
    if (cat.level === 3) {
      return `/pages/public/public-book-list?subject=${cat.subject}&categoryId=${cat.id}&level=3&title=${encodeURIComponent(cat.name)}`;
    }
    // 一级分类：跳转到分类列表页
    if (cat.level === 1) {
      return `/pages/public/public-category-list?subject=${cat.subject}&title=${encodeURIComponent(cat.name)}`;
    }
    return null;
  } else {
    // 非公共分类 (nav_categories)
    const rawId = parseInt(navCategoryId);
    if (isNaN(rawId)) return null;

    const [rows] = await pool.query(
      'SELECT id, name, page_path FROM nav_categories WHERE id = ? LIMIT 1',
      [rawId]
    );
    if (rows.length === 0) return null;

    return rows[0].page_path || null;
  }
}

/**
 * 批量为卡片列表解析 nav_category_id，填充 url 字段
 */
async function resolveCardsUrl(cards) {
  // 收集所有需要解析的 nav_category_id
  const publicIds = [];
  const navIds = [];

  for (const card of cards) {
    if (card.nav_category_id) {
      if (String(card.nav_category_id).startsWith('public_')) {
        const rawId = parseInt(String(card.nav_category_id).replace('public_', ''));
        if (!isNaN(rawId)) publicIds.push(rawId);
      } else {
        const rawId = parseInt(card.nav_category_id);
        if (!isNaN(rawId)) navIds.push(rawId);
      }
    }
  }

  // 批量查询公共分类
  const publicCatMap = {};
  if (publicIds.length > 0) {
    const placeholders = publicIds.map(() => '?').join(',');
    const [pubRows] = await pool.query(
      `SELECT id, name, subject, level, parentId FROM public_categories WHERE id IN (${placeholders})`,
      publicIds
    );
    for (const row of pubRows) {
      publicCatMap[row.id] = row;
    }
  }

  // 批量查询非公共分类
  const navCatMap = {};
  if (navIds.length > 0) {
    const placeholders = navIds.map(() => '?').join(',');
    const [navRows] = await pool.query(
      `SELECT id, name, page_path FROM nav_categories WHERE id IN (${placeholders})`,
      navIds
    );
    for (const row of navRows) {
      navCatMap[row.id] = row;
    }
  }

  // 填充 url
  for (const card of cards) {
    if (!card.nav_category_id) continue;

    if (String(card.nav_category_id).startsWith('public_')) {
      const rawId = parseInt(String(card.nav_category_id).replace('public_', ''));
      const cat = publicCatMap[rawId];
      if (cat) {
        if (cat.level === 2) {
          card.url = `/pages/public/public-book-list?subject=${cat.subject}&categoryId=${cat.id}&title=${encodeURIComponent(cat.name)}`;
        } else if (cat.level === 3) {
          card.url = `/pages/public/public-book-list?subject=${cat.subject}&categoryId=${cat.id}&level=3&title=${encodeURIComponent(cat.name)}`;
        } else if (cat.level === 1) {
          card.url = `/pages/public/public-category-list?subject=${cat.subject}&title=${encodeURIComponent(cat.name)}`;
        }
      }
    } else {
      const rawId = parseInt(card.nav_category_id);
      const cat = navCatMap[rawId];
      if (cat && cat.page_path) {
        card.url = cat.page_path;
      }
    }
  }

  return cards;
}

exports.getPublicCards = async (req, res) => {
  try {
    const { category } = req.query;
    let cards;
    if (category) {
      cards = await HomepageCard.findByCategory(category);
    } else {
      cards = await HomepageCard.findAll();
    }
    // 动态解析 nav_category_id 为 url
    cards = await resolveCardsUrl(cards);
    res.json(successResponse(cards));
  } catch (err) {
    console.error('Get public cards error:', err);
    res.json(errorResponse('Failed to fetch cards'));
  }
};

exports.getAdminCards = async (req, res) => {
  try {
    const cards = await HomepageCard.findAllAdmin();
    // 管理端也解析 url，便于预览
    cards = await resolveCardsUrl(cards);
    res.json(successResponse(cards));
  } catch (err) {
    console.error('Get admin cards error:', err);
    res.json(errorResponse('Failed to fetch cards'));
  }
};

/**
 * 获取所有可选的导航子项列表（供管理面板下拉选择）
 * 返回格式: [{ id: "public_479", name: "习题册", subject: "politics", url: "...", source: "public" }, ...]
 */
exports.getNavCategoryOptions = async (req, res) => {
  try {
    const options = [];

    // 1. 获取所有公共分类（二级和三级）
    const [subjects] = await pool.query(
      'SELECT id, name, subject_code, is_public FROM nav_subjects WHERE status = 1 ORDER BY sort ASC, id ASC'
    );

    for (const subject of subjects) {
      if (!subject.subject_code) continue;

      // 获取该科目下的二级分类
      const [secondCats] = await pool.query(
        'SELECT id, name, subject, level FROM public_categories WHERE subject = ? AND level = 2 ORDER BY sort ASC, id ASC',
        [subject.subject_code]
      );

      for (const cat of secondCats) {
        options.push({
          id: `public_${cat.id}`,
          name: `${subject.name} > ${cat.name}`,
          subject: cat.subject,
          url: `/pages/public/public-book-list?subject=${cat.subject}&categoryId=${cat.id}&title=${encodeURIComponent(cat.name)}`,
          source: 'public'
        });

        // 获取该二级分类下的三级分类
        const [thirdCats] = await pool.query(
          'SELECT id, name, subject, level FROM public_categories WHERE subject = ? AND level = 3 AND parentId = ? ORDER BY sort ASC, id ASC',
          [cat.subject, cat.id]
        );

        for (const tc of thirdCats) {
          options.push({
            id: `public_${tc.id}`,
            name: `${subject.name} > ${cat.name} > ${tc.name}`,
            subject: tc.subject,
            url: `/pages/public/public-book-list?subject=${tc.subject}&categoryId=${tc.id}&level=3&title=${encodeURIComponent(tc.name)}`,
            source: 'public'
          });
        }
      }
    }

    // 2. 获取所有非公共分类 (nav_categories)
    const [navCats] = await pool.query(
      `SELECT nc.id, nc.name, nc.page_path, ns.name as subject_name
       FROM nav_categories nc
       LEFT JOIN nav_subjects ns ON nc.subject_id = ns.id
       WHERE (nc.status = 1 OR nc.status IS NULL)
       ORDER BY nc.sort ASC, nc.id ASC`
    );

    for (const cat of navCats) {
      options.push({
        id: String(cat.id),
        name: cat.subject_name ? `${cat.subject_name} > ${cat.name}` : cat.name,
        url: cat.page_path || '',
        source: 'nav'
      });
    }

    res.json(successResponse(options));
  } catch (err) {
    console.error('Get nav category options error:', err);
    res.json(errorResponse('Failed to fetch nav category options'));
  }
};

exports.createCard = async (req, res) => {
  try {
    const id = await HomepageCard.create(req.body);
    res.json(successResponse({ id, ...req.body }));
  } catch (err) {
    console.error('Create card error:', err);
    res.json(errorResponse('Failed to create card'));
  }
};

exports.updateCard = async (req, res) => {
  try {
    const { id } = req.params;
    await HomepageCard.update(id, req.body);
    res.json(successResponse({ id, ...req.body }));
  } catch (err) {
    console.error('Update card error:', err);
    res.json(errorResponse('Failed to update card'));
  }
};

exports.deleteCard = async (req, res) => {
  try {
    const { id } = req.params;
    await HomepageCard.delete(id);
    res.json(successResponse({ id }));
  } catch (err) {
    console.error('Delete card error:', err);
    res.json(errorResponse('Failed to delete card'));
  }
};
