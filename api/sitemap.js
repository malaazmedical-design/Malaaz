const SUPABASE_URL = 'https://omsictbrqlsohrmxeuym.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tc2ljdGJycWxzb2hybXhldXltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTc1NzcsImV4cCI6MjA5NTI5MzU3N30.tbFL_7mWZ6qVUtgFkagfSwWdgni5JKRuCR8nbwqIqho';
const BASE_URL = 'https://www.malaaz.app';

const PAGE_SIZE = 1000;

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeArabic(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function toCleanSlug(value) {
  let decoded = String(value ?? '').trim();

  try {
    decoded = decodeURIComponent(decoded);
  } catch (_) {}

  return decoded
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}
function encodePostSlug(value) {
  let slug = String(value ?? '').trim();

  try {
    slug = decodeURIComponent(slug);
  } catch (_) {}

  return encodeURIComponent(slug);
}

function buildUrl(baseUrl, segments = []) {
  const encoded = segments
    .map(seg => toCleanSlug(seg))
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg));

  return `${baseUrl}/${encoded.join('/')}`;
}

function validDate(value) {
  if (!value) return null;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString().split('T')[0];
}

function getLatestDate(dates = []) {
  let latestMs = null;
  let latestIso = null;

  for (const value of dates) {
    if (!value) continue;

    const ms = new Date(value).getTime();

    if (!Number.isNaN(ms) && (latestMs === null || ms > latestMs)) {
      latestMs = ms;
      latestIso = new Date(ms).toISOString();
    }
  }

  return latestIso;
}

function buildProviderSlug(provider, allProviders = []) {
  const serviceType = String(provider.service_type || '').trim();
  const isDoctor = serviceType === 'كشف منزلي';

  const name = String(provider.name || '')
    .trim()
    .replace(/^(دكتور|د\.?)\s*/i, '');

  const grade = String(provider.grade || '').trim();
  const specialty = String(provider.specialty || serviceType).trim();

  const parts = [
    isDoctor ? 'دكتور' : '',
    name,
    grade,
    specialty
  ].filter(Boolean);

  const baseSlug = parts
    .join('-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  const hasCollision = allProviders.some(other =>
    String(other.id) !== String(provider.id) &&
    buildProviderBaseSlug(other) === baseSlug
  );

  return hasCollision
    ? `${baseSlug}-${String(provider.id).slice(-8)}`
    : baseSlug;
}

function buildProviderBaseSlug(provider) {
  const serviceType = String(provider.service_type || '').trim();
  const isDoctor = serviceType === 'كشف منزلي';

  const name = String(provider.name || '')
    .trim()
    .replace(/^(دكتور|د\.?)\s*/i, '');

  return [
    isDoctor ? 'دكتور' : '',
    name,
    String(provider.grade || '').trim(),
    String(provider.specialty || serviceType).trim()
  ]
    .filter(Boolean)
    .join('-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function makeEntry({
  loc,
  lastmod,
  changefreq = 'weekly',
  priority = '0.7'
}) {
  const date = validDate(lastmod);

  return [
    '  <url>',
    `    <loc>${xmlEscape(loc)}</loc>`,
    date ? `    <lastmod>${date}</lastmod>` : null,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    '  </url>'
  ].filter(Boolean).join('\n');
}

function splitProviderAreas(areasField) {
  if (!areasField) return [];

  if (Array.isArray(areasField)) {
    return areasField.flatMap(area =>
      String(area ?? '').split(/[,،]/)
    );
  }

  return String(areasField).split(/[,،]/);
}
function servesArea(provider, areaName) {
  const target = normalizeArabic(areaName);

  if (!target) return false;

  return splitProviderAreas(provider.areas).some(
    area => normalizeArabic(area) === target
  );
}

function servesService(provider, serviceName) {
  return (
    normalizeArabic(provider.service_type) ===
    normalizeArabic(serviceName)
  );
}

// جلب جميع السجلات باستخدام Pagination
async function fetchAllPages(url, headers, queryName) {
  const results = [];
  let offset = 0;
  let totalCount = null;

  while (true) {
    const response = await fetch(url, {
      headers: {
        ...headers,
        Range: `${offset}-${offset + PAGE_SIZE - 1}`,
        'Range-Unit': 'items',
        Prefer: 'count=exact'
      }
    });

    if (!response.ok) {
      const errorDetails = await response.text();

      const message = [
        'Supabase request failed',
        `Query: ${queryName}`,
        `Status: ${response.status}`,
        `Details: ${errorDetails}`
      ].join(' | ');

      console.error(message);
      throw new Error(message);
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
      throw new Error(`Invalid Supabase response: ${queryName}`);
    }

    const contentRange = response.headers.get('content-range');

    if (contentRange) {
      const match = contentRange.match(/\/(\d+|\*)$/);

      if (match && match[1] !== '*') {
        totalCount = Number(match[1]);
      }
    }

    results.push(...data);
    offset += data.length;

    if (data.length === 0) break;

    if (totalCount !== null && offset >= totalCount) break;

    if (totalCount === null && data.length < PAGE_SIZE) break;
  }

  return results;
}

module.exports = async function handler(req, res) {
  try {
    const headers = {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`
    };

    const postsUrl =
      `${SUPABASE_URL}/rest/v1/blog_posts` +
      '?select=id,slug,updated_at,created_at' +
      '&status=eq.published&order=id.asc';

   const areasUrl =
  `${SUPABASE_URL}/rest/v1/coverage_areas` +
  '?select=name,city,created_at' +
  '&is_active=eq.true&order=name.asc';

    const providersUrl =
      `${SUPABASE_URL}/rest/v1/providers` +
      '?select=id,name,service_type,specialty,grade,areas,created_at' +
      '&status=eq.active&order=id.asc';

    const [posts, areas, providers] = await Promise.all([
      fetchAllPages(postsUrl, headers, 'blog_posts'),
      fetchAllPages(areasUrl, headers, 'coverage_areas'),
      fetchAllPages(providersUrl, headers, 'providers')
    ]);

    const activeProviders = providers.filter(provider =>
      provider.service_type &&
      String(provider.service_type).trim() !== ''
    );

    const services = [
      { name: 'كشف منزلي', slug: 'كشف-منزلي', priority: '0.9' },
      { name: 'تمريض منزلي', slug: 'تمريض-منزلي', priority: '0.88' },
      { name: 'أشعة منزلية', slug: 'أشعة-منزلية', priority: '0.88' }
    ];

    const entries = [];
    const seenLocs = new Set();

    function addUrl(item) {
      if (!item.loc || seenLocs.has(item.loc)) return;

      seenLocs.add(item.loc);
      entries.push(makeEntry(item));
    }

    const latestPostDate = getLatestDate(
      posts.map(post => post.updated_at || post.created_at)
    );

    const latestProviderDate = getLatestDate(
      activeProviders.map(provider => provider.created_at)
    );

    const staticPages = [
      {
        loc: `${BASE_URL}/`,
        lastmod: getLatestDate([latestProviderDate, latestPostDate]),
        changefreq: 'daily',
        priority: '1.0'
      },
      {
        loc: `${BASE_URL}/landing.html`,
        lastmod: latestProviderDate,
        changefreq: 'weekly',
        priority: '0.92'
      },
      {
        loc: buildUrl(BASE_URL, ['مقالات']),
        lastmod: latestPostDate,
        changefreq: 'daily',
        priority: '0.85'
      },
      {
        loc: `${BASE_URL}/faq.html`,
        changefreq: 'monthly',
        priority: '0.75'
      },
      {
       loc: `${BASE_URL}/about.html`,
       changefreq: 'monthly',
       priority: '0.75'
      },
      {
        loc: `${BASE_URL}/prices.html`,
        changefreq: 'monthly',
        priority: '0.85'
      },
      {
        loc: `${BASE_URL}/privacy.html`,
        changefreq: 'yearly',
        priority: '0.3'
      },
      {
        loc: `${BASE_URL}/delete-account.html`,
        changefreq: 'yearly',
        priority: '0.3'
      }
    ];

    staticPages.forEach(addUrl);
    activeProviders.forEach(provider => {
  if (!provider.id || !provider.name) return;

  const slug = buildProviderSlug(provider, activeProviders);

  addUrl({
    loc: `${BASE_URL}/مقدم-الخدمة/${encodeURIComponent(slug)}`,
    lastmod: provider.created_at,
    changefreq: 'weekly',
    priority: '0.75'
  });
});

    if (activeProviders.length > 0) {
      addUrl({
        loc: buildUrl(BASE_URL, ['مقدمو-الخدمة']),
        lastmod: latestProviderDate,
        changefreq: 'daily',
        priority: '0.95'
      });
    }

    services.forEach(service => {
      const matchingProviders = activeProviders.filter(provider =>
        servesService(provider, service.name)
      );

      if (matchingProviders.length === 0) return;

      addUrl({
        loc: buildUrl(BASE_URL, [service.slug]),
        lastmod: getLatestDate(
          matchingProviders.map(provider => provider.created_at)
        ),
        changefreq: 'daily',
        priority: service.priority
      });
    });

    // تجميع المناطق المتشابهة إملائيًا مع الاحتفاظ بأفضل كتابة
const uniqueAreas = new Map();

function areaNameScore(name) {
  return (String(name).match(/[أإآةى]/g) || []).length;
}

areas.forEach(area => {
  if (!area.name) return;

  if (!['القاهرة', 'الجيزة', 'الإسكندرية'].includes(area.city)) {
    return;
  }

  const key = `${area.city}:${normalizeArabic(area.name)}`;
  const existing = uniqueAreas.get(key);

  if (
    !existing ||
    areaNameScore(area.name) > areaNameScore(existing.name)
  ) {
    uniqueAreas.set(key, area);
  }
});

Array.from(uniqueAreas.values()).forEach(area => {
  const areaProviders = activeProviders.filter(provider =>
    servesArea(provider, area.name)
  );

  if (areaProviders.length === 0) return;

  const areaLastmod = getLatestDate([
    area.created_at,
    ...areaProviders.map(provider => provider.created_at)
  ]);

  addUrl({
    loc: buildUrl(BASE_URL, ['مقدمو-الخدمة', area.name]),
    lastmod: areaLastmod,
    changefreq: 'weekly',
    priority: '0.85'
  });

  services.forEach(service => {
    const matchingProviders = areaProviders.filter(provider =>
      servesService(provider, service.name)
    );

    if (matchingProviders.length === 0) return;

    addUrl({
      loc: buildUrl(BASE_URL, [service.slug, area.name]),
      lastmod: getLatestDate([
        area.created_at,
        ...matchingProviders.map(provider => provider.created_at)
      ]),
      changefreq: 'weekly',
      priority: service.priority
    });
  });
});
    posts.forEach(post => {
      if (!post.slug && !post.id) return;

      const postUrl = post.slug
  ? `${buildUrl(BASE_URL, ['مقالات'])}/${encodePostSlug(post.slug)}`
  : `${BASE_URL}/blog-post.html?id=${encodeURIComponent(
      String(post.id).trim()
    )}`;

      addUrl({
        loc: postUrl,
        lastmod: post.updated_at || post.created_at,
        changefreq: 'monthly',
        priority: '0.75'
      });
    });

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries,
      '</urlset>'
    ].join('\n');

    const buffer = Buffer.from(xml, 'utf8');

    res.writeHead(200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=1800, s-maxage=3600',
      'Content-Length': buffer.length
    });

    res.end(buffer);

  } catch (error) {
    console.error('Sitemap generation error:', error);

    res.writeHead(503, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store'
    });

    res.end('Sitemap temporarily unavailable');
  }
};
