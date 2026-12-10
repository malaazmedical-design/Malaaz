// Extract provider UUID from the profile URL slug.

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
// Load the same public snapshot used by the mobile app.
const SNAPSHOT_URL =
  'https://omsictbrqlsohrmxeuym.supabase.co/storage/v1/object/public/public-snapshots/providers.json';

const MAX_AGE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 6000;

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

    const age = Date.now() -
      new Date(data?.generated_at).getTime();

    if (!Number.isFinite(age) || age > MAX_AGE_MS) {
      return null;
    }

    if (!Array.isArray(data.providers) || !data.providers.length) {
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
function getProviderData(snapshot, providerId) {
  if (!snapshot || !providerId) return null;

  const normalizeArabic = value =>
    String(value ?? '')
      .trim()
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ');

  const provider = snapshot.providers.find(
    p => String(p.id).toLowerCase() === providerId.toLowerCase()
  );

  if (!provider) return null;

  const providerServices = snapshot.providerServices.filter(
    ps =>
      String(ps.provider_id).toLowerCase() === providerId.toLowerCase() &&
      ps.is_active === true
  );

  const reviews = snapshot.reviews.filter(
    r => String(r.provider_id).toLowerCase() === providerId.toLowerCase()
  );

  const rawAreas = Array.isArray(provider.areas)
    ? provider.areas
    : String(provider.areas || provider.area || '').split(',');

  const providerAreaNames = rawAreas.map(normalizeArabic);

  const areas = snapshot.areas.filter(area =>
    providerAreaNames.includes(normalizeArabic(area.name))
  );

  return {
    provider,
    providerServices,
    reviews,
    areas,
    subs: snapshot.subs
  };
}
module.exports = async function handler(req, res) {
  try {
    const slug = req.query.slug || '';
    const providerId = extractProviderId(slug);

    if (!providerId) {
      return res.status(404).send('مقدم الخدمة غير موجود');
    }

    const snapshot = await fetchPublicSnapshot();

    if (!snapshot) {
      return res.status(503).send('البيانات غير متاحة حاليًا');
    }

    const data = getProviderData(snapshot, providerId);

    if (!data) {
      return res.status(404).send('مقدم الخدمة غير موجود');
    }

   return res.status(200).json({
  success: true,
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
    return res.status(500).send('حدث خطأ أثناء تحميل الصفحة');
  }
};
