const SUPABASE_URL = 'https://omsictbrqlsohrmxeuym.supabase.co';

// ضع هنا نفس قيمة SUPABASE_KEY الحالية لديك
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tc2ljdGJycWxzb2hybXhldXltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTc1NzcsImV4cCI6MjA5NTI5MzU3N30.tbFL_7mWZ6qVUtgFkagfSwWdgni5JKRuCR8nbwqIqho';

const BASE_URL = 'https://www.malaaz.app';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
}

function formatDate(date) {
  if (!date) return '';

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return '';

  return parsed.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Africa/Cairo'
  });
}

function replaceElementContent(html, id, content) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const regex = new RegExp(
    `(<[^>]+id="${escapedId}"[^>]*>)[\\s\\S]*?(<\\/[^>]+>)`
  );

  return html.replace(regex, (_, opening, closing) => {
    return opening + content + closing;
  });
}

function replaceMeta(html, attribute, name, value) {
  const escapedValue = escapeHtml(value);

  const regex = new RegExp(
    `(<meta\\s+${attribute}="${name}"\\s+content=")[^"]*(")`,
    'i'
  );

  return html.replace(regex, (_, before, after) => {
    return before + escapedValue + after;
  });
}

function replaceLink(html, rel, value) {
  const escapedValue = escapeHtml(value);

  const regex = new RegExp(
    `(<link\\s+rel="${rel}"\\s+href=")[^"]*(")`,
    'i'
  );

  return html.replace(regex, (_, before, after) => {
    return before + escapedValue + after;
  });
}

module.exports = async function handler(req, res) {

  const id = req.query.id
    ? String(req.query.id)
    : null;

  const slug = req.query.slug
    ? safeDecode(String(req.query.slug))
    : null;

  if (!id && !slug) {
    res.status(400).send('Missing article ID or slug');
    return;
  }

  let html;

  // تحميل قالب المقال
  try {
    const templateRes = await fetch(
      `${BASE_URL}/blog-post-template.html`
    );

    if (!templateRes.ok) {
      throw new Error('Template unavailable');
    }

    html = await templateRes.text();

  } catch (error) {
    res.status(500).send('Template load error');
    return;
  }

  // تجهيز استعلام Supabase
  const query = new URLSearchParams();

  query.set(
    'select',
    'id,title,slug,summary,content,category,read_time,emoji,created_at,updated_at'
  );

  query.set('status', 'eq.published');

  if (slug) {
    query.set('slug', `eq.${slug}`);
  } else {
    query.set('id', `eq.${id}`);
  }

  // جلب المقال
  let post;

  try {

    const supaRes = await fetch(
      `${SUPABASE_URL}/rest/v1/blog_posts?${query.toString()}`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`
        }
      }
    );

    if (!supaRes.ok) {
      throw new Error('Supabase request failed');
    }

    const data = await supaRes.json();

    post = Array.isArray(data) ? data[0] : null;

  } catch (error) {

    res.status(502).send('Article data unavailable');
    return;

  }

  // المقال غير موجود أو غير منشور
  if (!post) {

    res.status(404).send(
      '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>المقال غير موجود — ملاذ</title></head><body><h1>لم يتم العثور على المقال</h1><a href="/مقالات">العودة للمقالات</a></body></html>'
    );

    return;
  }

  // بيانات SEO
  const title = `${post.title} — ملاذ`;

  const description = post.summary ||
    'اقرأ المقالات الطبية المتخصصة من ملاذ للرعاية الطبية المنزلية.';

  const pageUrl = post.slug
    ? `${BASE_URL}/مقالات/${encodeURIComponent(post.slug)}`
    : `${BASE_URL}/blog-post.html?id=${encodeURIComponent(post.id)}`;

  // تحديث Title
  html = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(title)}</title>`
  );

  // تحديث Meta Description
  html = replaceMeta(
    html,
    'name',
    'description',
    description
  );

  // تحديث Canonical
  html = replaceLink(
    html,
    'canonical',
    pageUrl
  );

  // تحديث Open Graph
  html = replaceMeta(
    html,
    'property',
    'og:title',
    title
  );

  html = replaceMeta(
    html,
    'property',
    'og:description',
    description
  );

  html = replaceMeta(
    html,
    'property',
    'og:url',
    pageUrl
  );

  // تحديث Twitter
  html = replaceMeta(
    html,
    'name',
    'twitter:title',
    title
  );

  html = replaceMeta(
    html,
    'name',
    'twitter:description',
    description
  );

  // بيانات Article Schema
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: description,
    author: {
      '@type': 'Organization',
      name: 'ملاذ للرعاية الطبية المنزلية'
    },
    publisher: {
      '@type': 'Organization',
      name: 'ملاذ',
      logo: {
        '@type': 'ImageObject',
        url: `${BASE_URL}/og-image.jpg`
      }
    },
    datePublished: post.created_at,
    dateModified: post.updated_at || post.created_at,
    mainEntityOfPage: pageUrl,
    image: `${BASE_URL}/og-image.jpg`
  };

  const safeSchema = JSON.stringify(schema)
    .replace(/</g, '\\u003c');

  const breadcrumbSchema = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'الرئيسية',
      item: `${BASE_URL}/`
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: 'المقالات',
      item: `${BASE_URL}/مقالات`
    },
    {
      '@type': 'ListItem',
      position: 3,
      name: post.title,
      item: pageUrl
    }
  ]
};

const safeBreadcrumbSchema = JSON.stringify(breadcrumbSchema)
  .replace(/</g, '\\u003c');

  html = html.replace(
    /<script type="application\/ld\+json" id="article-schema">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json" id="article-schema">${safeSchema}</script>`
  );

    html = html.replace(
    /<script type="application\/ld\+json" id="breadcrumb-schema">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json" id="breadcrumb-schema">${safeBreadcrumbSchema}</script>`
  );

  // تجهيز بيانات المقال للعرض
  const category = post.category || 'طبي';

  const articleDate = formatDate(post.created_at);

  const readTime = Number(post.read_time) || 5;

  // حقن بيانات المقال داخل HTML
  html = replaceElementContent(
    html,
    'art-category',
    escapeHtml(category)
  );

  html = replaceElementContent(
    html,
    'art-category-bc',
    escapeHtml(category)
  );

  html = replaceElementContent(
    html,
    'art-title',
    escapeHtml(post.title)
  );

  html = replaceElementContent(
    html,
    'art-date',
    `📅 ${escapeHtml(articleDate)}`
  );

  html = replaceElementContent(
    html,
    'art-read-time',
    `⏱️ ${readTime} دقائق قراءة`
  );

  // حقن محتوى المقال
  // يجب أن يكون HTML المقال موثوقًا ومنشأً من محرر الإدارة.
  html = replaceElementContent(
    html,
    'art-content',
    post.content || ''
  );

  // إخفاء شاشة التحميل وإظهار المقال مباشرة
  html = html.replace(
    /<div class="loading" id="loading-state">/,
    '<div class="loading" id="loading-state" style="display:none">'
  );

  html = html.replace(
    /<div id="article-wrap" style="display:none">/,
    '<div id="article-wrap" style="display:block">'
  );

  // تجهيز روابط المشاركة
  const shareUrl = encodeURIComponent(pageUrl);

  const shareText = encodeURIComponent(
    `📖 ${post.title}\n${pageUrl}`
  );

  html = html.replace(
    /(<a id="share-fb"[^>]*?)>/,
    `$1 href="https://www.facebook.com/sharer/sharer.php?u=${shareUrl}">`
  );

  html = html.replace(
    /(<a id="share-wa"[^>]*?)>/,
    `$1 href="https://wa.me/?text=${shareText}">`
  );

  html = html.replace(
    /<div class="share-bar" id="share-bar" style="display:none">/,
    '<div class="share-bar" id="share-bar" style="display:flex">'
  );

  // إرسال HTML النهائي
  const buffer = Buffer.from(html, 'utf8');

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300, s-maxage=3600',
    'Content-Length': buffer.length
  });

  res.end(buffer);
};
