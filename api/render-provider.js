// ============================================
// Malaaz - Single Provider Profile API
// Snapshot first, Supabase REST fallback
// ============================================

// استخدم نفس القيم الموجودة في render-providers.js
const SUPABASE_URL = 'https://omsictbrqlsohrmxeuym.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tc2ljdGJycWxzb2hybXhldXltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTc1NzcsImV4cCI6MjA5NTI5MzU3N30.tbFL_7mWZ6qVUtgFkagfSwWdgni5JKRuCR8nbwqIqho';

const H = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  Accept: 'application/json'
};

const SNAPSHOT_URL =
  `${SUPABASE_URL}/storage/v1/object/public/public-snapshots/providers.json`;

const MAX_AGE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 6000;


// ============================================
// Extract provider UUID from URL slug
// ============================================

function extractProviderId(slug) {
  if (!slug || typeof slug !== 'string') return null;

  let decodedSlug;

  try {
    decodedSlug = decodeURIComponent(slug).trim();
  } catch (e) {
    return null;
  }

  const match = decodedSlug.match(
    /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
  );

  return match ? match[1].toLowerCase() : null;
}


// ============================================
// Arabic normalization
// ============================================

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


// ============================================
// Extract provider areas
// ============================================

function getProviderAreas(provider) {
  const rawAreas = Array.isArray(provider.areas)
    ? provider.areas
    : String(provider.areas || provider.area || '').split(/[,،]/);

  return rawAreas
    .map(area => String(area ?? '').trim())
    .filter(Boolean);
}


// ============================================
// Snapshot loader
// ============================================

async function fetchPublicSnapshot() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(SNAPSHOT_URL, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' }
    });

    if (!res.ok) return null;

    const data = await res.json();

    const generatedAt = new Date(data?.generated_at).getTime();
    const age = Date.now() - generatedAt;

    if (
      !Number.isFinite(age) ||
      age < 0 ||
      age > MAX_AGE_MS
    ) {
      return null;
    }

    if (!Array.isArray(data.providers)) {
      return null;
    }

    return {
      providers: data.providers,
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
      subs: Array.isArray(data.subs) ? data.subs : [],
      areas: Array.isArray(data.areas) ? data.areas : [],
      providerServices: Array.isArray(data.providerServices)
        ? data.providerServices
        : [],
      pins: Array.isArray(data.pins) ? data.pins : []
    };

  } catch (error) {
    return null;

  } finally {
    clearTimeout(timer);
  }
}


// ============================================
// Get provider data from Snapshot
// ============================================

function getProviderData(snapshot, providerId) {
  if (!snapshot || !providerId) return null;

  const provider = snapshot.providers.find(
    p => String(p.id).toLowerCase() === providerId.toLowerCase()
  );

  if (!provider || provider.status !== 'active') {
    return null;
  }

  const providerServices = snapshot.providerServices.filter(
    ps =>
      String(ps.provider_id).toLowerCase() === providerId.toLowerCase() &&
      ps.is_active === true
  );

  const reviews = snapshot.reviews.filter(
    r =>
      String(r.provider_id).toLowerCase() === providerId.toLowerCase()
  );

  const providerAreaNames = getProviderAreas(provider)
    .map(normalizeArabic);

  const areas = snapshot.areas.filter(area =>
    providerAreaNames.includes(normalizeArabic(area.name))
  );

  return {
    provider,
    providerServices,
    reviews,
    areas: areas.length
      ? areas
      : getProviderAreas(provider).map(name => ({ name })),
    subs: snapshot.subs,
    source: 'snapshot'
  };
}


// ============================================
// Supabase REST request
// ============================================

async function supaFetchWithStatus(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/${path}`,
      {
        signal: ctrl.signal,
        headers: H
      }
    );

    if (!response.ok) {
      return {
        data: [],
        ok: false,
        status: response.status
      };
    }

    return {
      data: await response.json(),
      ok: true,
      status: response.status
    };

  } catch (error) {
    return {
      data: [],
      ok: false,
      status: 0
    };

  } finally {
    clearTimeout(timer);
  }
}


// ============================================
// Supabase database fallback
// ============================================

async function fetchProviderFromDatabase(providerId) {
  const encodedId = encodeURIComponent(providerId);

  // 1. Get active provider
  const providerResult = await supaFetchWithStatus(
    `providers?select=*&id=eq.${encodedId}&status=eq.active&limit=1`
  );

  if (!providerResult.ok) {
    throw new Error('Provider database query failed');
  }

  const provider = providerResult.data[0];

  if (!provider) return null;

  // 2. Fetch active services and approved reviews in parallel
  const [servicesResult, reviewsResult] = await Promise.all([
    supaFetchWithStatus(
      `provider_services?select=id,provider_id,sub_service_id,custom_price,is_active,duration_min,sub_services(id,name,service_name,group_name,price_min,price_min_specialist,price_min_consultant)&provider_id=eq.${encodedId}&is_active=eq.true`
    ),

    supaFetchWithStatus(
`reviews?select=provider_id,rating&provider_id=eq.${encodedId}&is_approved=eq.true`    )
  ]);

  if (!servicesResult.ok || !reviewsResult.ok) {
    throw new Error('Provider related data query failed');
  }

  return {
    provider,
    providerServices: servicesResult.data,
    reviews: reviewsResult.data,
    areas: getProviderAreas(provider).map(name => ({ name })),
    subs: [],
    source: 'database'
  };
}


// ============================================
// API Handler
// ============================================

module.exports = async function handler(req, res) {
  try {
    const slug = req.query.slug || '';
    const providerId = extractProviderId(slug);

    if (!providerId) {
      return res.status(404).send('مقدم الخدمة غير موجود');
    }

    // First attempt: public Snapshot
    const snapshot = await fetchPublicSnapshot();

    let data = snapshot
      ? getProviderData(snapshot, providerId)
      : null;

    // Fallback: Supabase REST
    if (!data) {
      data = await fetchProviderFromDatabase(providerId);
    }

    if (!data) {
      return res.status(404).send('مقدم الخدمة غير موجود');
    }

    // Temporary JSON response for testing
    return res.status(200).json({
      success: true,
      source: data.source,

      provider: {
        id: data.provider.id,
        name: data.provider.name,
        service_type: data.provider.service_type,
        grade: data.provider.grade,
        specialty: data.provider.specialty
      },

      services: data.providerServices.length,
      reviews: data.reviews.length,
      areas: data.areas.length
    });

  } catch (error) {
    console.error('Provider profile error:', error);

    return res
      .status(500)
      .send('حدث خطأ أثناء تحميل الصفحة');
  }
};
