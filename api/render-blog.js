const fs = require('fs');
const path = require('path');

const SUPABASE_URL = 'https://omsictbrqlsohrmxeuym.supabase.co';

// ضع هنا نفس Supabase anon key الموجود حاليًا في blog.html
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tc2ljdGJycWxzb2hybXhldXltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTc1NzcsImV4cCI6MjA5NTI5MzU3N30.tbFL_7mWZ6qVUtgFkagfSwWdgni5JKRuCR8nbwqIqho';

const BASE_URL = 'https://www.malaaz.app';


/* =========================
   HTML Helpers
========================= */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}


function getPostUrl(id, slug) {
  return slug
    ? `/مقالات/${encodeURIComponent(String(slug))}`
    : `/blog-post.html?id=${encodeURIComponent(String(id))}`;
}


function formatDate(date) {
  if (!date) return '';

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return '';

  return parsed.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}


/* =========================
   Featured Article
========================= */

function buildFeatured(post) {
  const url = escapeHtml(getPostUrl(post.id, post.slug));

  return `
    <a href="${url}" class="featured-card">

      <div class="feat-img">
        ${escapeHtml(post.emoji || '📝')}
      </div>

      <div class="feat-body">

        <span class="feat-tag">
          ${escapeHtml(post.category || 'طبي')}
        </span>

        <h2>${escapeHtml(post.title)}</h2>

        <p>${escapeHtml(post.summary || '')}</p>

        <div class="feat-meta">

          <span>
            📅 ${escapeHtml(formatDate(post.created_at))}
          </span>

          <span>
            ⏱️ ${escapeHtml(post.read_time || 5)} دقائق
          </span>

        </div>

        <span class="feat-read">
          اقرأ المقال ←
        </span>

      </div>
    </a>
  `;
}


/* =========================
   Article Card
========================= */

function buildCard(post) {
  const url = escapeHtml(getPostUrl(post.id, post.slug));

  return `
    <a href="${url}" class="article-card">

      <div class="art-thumb">

        ${escapeHtml(post.emoji || '📝')}

        <span class="art-tag">
          ${escapeHtml(post.category || 'طبي')}
        </span>

      </div>

      <div class="art-body">

        <h3>${escapeHtml(post.title)}</h3>

        <p>${escapeHtml(post.summary || '')}</p>

        <div class="art-footer">

          <span>
            ⏱️ ${escapeHtml(post.read_time || 5)} دقائق
          </span>

          <div style="display:flex;align-items:center;gap:6px">

            <button
              class="art-share"
              type="button"
              data-share-id="${escapeHtml(post.id)}"
              data-share-title="${escapeHtml(post.title)}"
              data-share-slug="${escapeHtml(post.slug || '')}"
              aria-label="مشاركة المقال"
            >🔗</button>

            <span class="art-arrow">
              اقرأ ←
            </span>

          </div>

        </div>

      </div>

    </a>
  `;
}


/* =========================
   Replace Marker Content
========================= */

function replaceBetweenMarkers(html, startMarker, endMarker, content) {

  const start = html.indexOf(startMarker);

  if (start === -1) {
    throw new Error(`Missing marker: ${startMarker}`);
  }

  const contentStart = start + startMarker.length;

  const end = html.indexOf(endMarker, contentStart);

  if (end === -1) {
    throw new Error(`Missing marker: ${endMarker}`);
  }

  return (
    html.slice(0, contentStart) +
    content +
    html.slice(end)
  );
}


/* =========================
   Cache
========================= */

function setCache(res, fallback = false) {

  if (fallback) {

    res.setHeader(
      'Cache-Control',
      'public, s-maxage=30, stale-while-revalidate=300'
    );

  } else {

    res.setHeader(
      'Cache-Control',
      'public, s-maxage=300, stale-while-revalidate=600'
    );

  }
}


/* =========================
   Response
========================= */

function sendHtml(res, html, fallback = false) {

  setCache(res, fallback);

  res.setHeader(
    'Content-Type',
    'text/html; charset=utf-8'
  );

  res.status(200).send(html);
}


/* =========================
   Read Blog Shell
========================= */

async function getShell() {

  const shellPath = path.join(
    process.cwd(),
    'blog.html'
  );

  return fs.promises.readFile(shellPath, 'utf8');
}


/* =========================
   Get Published Posts
========================= */

async function getPosts() {

  const url = new URL(
    `${SUPABASE_URL}/rest/v1/blog_posts`
  );

  url.searchParams.set(
    'select',
    'id,title,slug,summary,created_at,read_time,category,emoji'
  );

  url.searchParams.set(
    'status',
    'eq.published'
  );

  url.searchParams.set(
    'order',
    'created_at.desc'
  );

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    10000
  );

  try {

    const response = await fetch(url.toString(), {

      method: 'GET',

      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Accept: 'application/json'
      },

      signal: controller.signal

    });

    if (!response.ok) {
      throw new Error(
        `Supabase returned ${response.status}`
      );
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
      throw new Error('Invalid Supabase response');
    }

    return data;

  } finally {

    clearTimeout(timeout);

  }
}

/* =========================
   Build Blog Collection Schema
========================= */

function buildBlogCollectionSchema(posts) {
  const items = posts.map((post, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    url: `${BASE_URL}${getPostUrl(post.id, post.slug)}`,
    name: post.title
  }));

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${BASE_URL}/%D9%85%D9%82%D8%A7%D9%84%D8%A7%D8%AA#webpage`,
    name: 'مقالات ملاذ — رعاية طبية منزلية',
    description: 'مقالات طبية متخصصة ونصائح صحية من ملاذ.',
    url: `${BASE_URL}/%D9%85%D9%82%D8%A7%D9%84%D8%A7%D8%AA`,
    inLanguage: 'ar-EG',
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items
    }
  };
}

/* =========================
   Main Handler
========================= */

module.exports = async function handler(req, res) {

  if (req.method !== 'GET' && req.method !== 'HEAD') {

    res.setHeader('Allow', 'GET, HEAD');

    return res.status(405).send('Method Not Allowed');

  }


  /* Read Original Blog HTML */

  let shell;

  try {

    shell = await getShell();

  } catch (error) {

    console.error(
      'Blog shell error:',
      error.message
    );

    return res.status(500).send(
      'Blog page unavailable'
    );

  }


  /* HEAD Request */

  if (req.method === 'HEAD') {

    setCache(res);

    res.setHeader(
      'Content-Type',
      'text/html; charset=utf-8'
    );

    return res.status(200).end();

  }


  try {

    /* Check Supabase Key */

    if (
      !SUPABASE_KEY ||
      SUPABASE_KEY === 'YOUR_EXISTING_SUPABASE_ANON_KEY'
    ) {

      throw new Error(
        'Supabase anon key is not configured'
      );

    }


    /* Get Articles */

    const posts = await getPosts();

    /* Build Featured Article */

    const featuredHtml = posts.length

      ? buildFeatured(posts[0])

      : `
        <div class="empty">
          <div class="empty-icon">📭</div>
          <p>لا توجد مقالات بعد</p>
        </div>
      `;


    /* Build Articles Grid */

    const gridHtml = posts.length > 1

      ? posts.slice(1).map(buildCard).join('')

      : `
        <p style="color:var(--muted);font-size:14px">
          مقالات جديدة قريباً...
        </p>
      `;


    /* Start With Original HTML */

    let html = shell;


    /* Replace Featured Content Using Markers */

    html = replaceBetweenMarkers(
      html,
      '<!--BLOG_FEATURED_START-->',
      '<!--BLOG_FEATURED_END-->',
      featuredHtml
    );


    /* Replace Grid Content Using Markers */

    html = replaceBetweenMarkers(
      html,
      '<!--BLOG_GRID_START-->',
      '<!--BLOG_GRID_END-->',
      gridHtml
    );


  /* Inject SSR Flag And Blog Collection Schema */

if (!/<head\b[^>]*>/i.test(html)) {
  throw new Error('HTML head tag not found');
}

const blogSchemaScript = `
  <script type="application/ld+json">
    ${JSON.stringify(buildBlogCollectionSchema(posts)).replace(/</g, '\\u003c')}
  </script>
`;

html = html.replace(
  /<head\b[^>]*>/i,
  match => `
    ${match}
    <script>
      window.__BLOG_SSR__ = true;
    </script>
    ${blogSchemaScript}
  `
);


    /* Server-Side Share Handler */

    const shareScript = `

      <script>

        document.addEventListener('click', function(event) {

          const button = event.target.closest('[data-share-id]');

          if (!button) return;

          event.preventDefault();
          event.stopPropagation();

          const id = button.dataset.shareId;
          const title = button.dataset.shareTitle;
          const slug = button.dataset.shareSlug;

          if (typeof sharePost === 'function') {

            sharePost(id, title, slug);

          } else {

            const postUrl = slug
              ? '/مقالات/' + encodeURIComponent(slug)
              : '/blog-post.html?id=' + encodeURIComponent(id);

            const url = window.location.origin + postUrl;

            window.open(
              'https://wa.me/?text=' +
              encodeURIComponent('📖 ' + title + '\\n' + url),
              '_blank',
              'noopener,noreferrer'
            );

          }

        });

      </script>

    `;


    /* Insert Share Handler Before Body Ends */

    if (!/<\/body>/i.test(html)) {
      throw new Error('HTML body closing tag not found');
    }

    html = html.replace(
      /<\/body>/i,
      `${shareScript}</body>`
    );


    /* Send SSR HTML */

    sendHtml(res, html);


  } catch (error) {

    console.error(
      'Blog SSR fallback:',
      error.message
    );


    /*
      If SSR fails:
      Return Original Blog HTML.
      Browser-side loadPosts() will work normally
      because SSR flag was not injected.
    */

    sendHtml(res, shell, true);

  }

};
