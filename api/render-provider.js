// ============================================
// Malaaz - Single Provider Profile Page
// Snapshot first, Supabase REST fallback
// ============================================

const SUPABASE_URL = 'https://omsictbrqlsohrmxeuym.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tc2ljdGJycWxzb2hybXhldXltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTc1NzcsImV4cCI6MjA5NTI5MzU3N30.tbFL_7mWZ6qVUtgFkagfSwWdgni5JKRuCR8nbwqIqho';

const BASE_URL = 'https://www.malaaz.app';

const H = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  Accept: 'application/json'
};

const SNAPSHOT_URL =
  `${SUPABASE_URL}/storage/v1/object/public/public-snapshots/providers.json`;

const MAX_AGE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 6000;

const { getBookingPartial } = require('./booking-partial');


// ============================================
// Helpers
// ============================================

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function safeDecode(value) {
  try {
    return decodeURIComponent(String(value ?? '').replace(/\+/g, '%20'));
  } catch (e) {
    return String(value ?? '');
  }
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

function extractProviderId(slug) {
  if (!slug || typeof slug !== 'string') return null;

  const decoded = safeDecode(slug).trim();

  const match = decoded.match(
    /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
  );

  return match ? match[1].toLowerCase() : null;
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

function getProviderAreas(provider) {
  const raw = Array.isArray(provider.areas)
    ? provider.areas
    : String(provider.areas || provider.area || '').split(/[,،]/);

  return raw
    .map(item => {
      if (item && typeof item === 'object') return String(item.name || '').trim();
      return String(item ?? '').trim();
    })
    .filter(Boolean);
}

function safePhotoUrl(url) {
  const value = String(url || '').trim();

  if (!/^https:\/\//i.test(value)) return '';

  return value;
}

function formatPrice(value) {
  if (value === null || value === undefined || value === '') return '—';

  const number = Number(value);

  if (!Number.isFinite(number)) return '—';

  return new Intl.NumberFormat('ar-EG').format(number);
}


// ============================================
// Snapshot loader
// ============================================

async function fetchPublicSnapshot() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(SNAPSHOT_URL, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' }
    });

    if (!response.ok) return null;

    const data = await response.json();

    const generatedAt = new Date(data?.generated_at).getTime();
    const age = Date.now() - generatedAt;

    if (
      !Number.isFinite(age) ||
      age < 0 ||
      age > MAX_AGE_MS ||
      !Array.isArray(data.providers)
    ) {
      return null;
    }

    return {
      providers: data.providers,
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
      subs: Array.isArray(data.subs) ? data.subs : [],
      areas: Array.isArray(data.areas) ? data.areas : [],
      providerServices: Array.isArray(data.providerServices)
        ? data.providerServices
        : []
    };

  } catch (error) {
    return null;

  } finally {
    clearTimeout(timer);
  }
}


// ============================================
// Provider data from Snapshot
// ============================================

function getProviderData(snapshot, providerId) {
  if (!snapshot || !providerId) return null;

  const provider = snapshot.providers.find(
    p => String(p.id).toLowerCase() === providerId
  );

  if (!provider || provider.status !== 'active') {
    return null;
  }

  const providerServices = snapshot.providerServices.filter(ps =>
    String(ps.provider_id).toLowerCase() === providerId &&
    ps.is_active === true
  );

  const reviews = snapshot.reviews.filter(r =>
    String(r.provider_id).toLowerCase() === providerId &&
    r.is_approved === true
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
// Supabase REST
// ============================================

async function supaFetch(path) {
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
      return { data: [], ok: false };
    }

    return {
      data: await response.json(),
      ok: true
    };

  } catch (error) {
    return { data: [], ok: false };

  } finally {
    clearTimeout(timer);
  }
}


// ============================================
// Database fallback
// ============================================

async function fetchProviderFromDatabase(providerId) {
  const id = encodeURIComponent(providerId);

  const providerResult = await supaFetch(
    `public_providers?select=*&id=eq.${id}&status=eq.active&limit=1`
  );

  if (!providerResult.ok) {
    throw new Error('Provider query failed');
  }

  const provider = providerResult.data[0];

  if (!provider) return null;

  const [servicesResult, reviewsResult] = await Promise.all([
    supaFetch(
      `provider_services?select=id,provider_id,sub_service_id,custom_price,is_active,duration_min,sub_services(id,name,service_name,group_name,duration,price_min,price_min_specialist,price_min_consultant)&provider_id=eq.${id}&is_active=eq.true`
    ),

    supaFetch(
      `reviews?select=provider_id,client_name,rating,text,created_at&provider_id=eq.${id}&is_approved=eq.true&order=created_at.desc&limit=10`
    )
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
// Normalize provider services
// ============================================

function buildProviderServices(data) {
  const provider = data.provider;
  const isConsultant = provider.grade === 'استشاري';

  return data.providerServices.map(ps => {
    let sub = ps.sub_services || null;

    if (!sub && ps.sub_service_id) {
      sub = data.subs.find(
        item => String(item.id) === String(ps.sub_service_id)
      );
    }

    if (!sub) return null;

    const tierPrice = isConsultant
      ? sub.price_min_consultant
      : sub.price_min_specialist;

    const price =
      ps.custom_price ??
      tierPrice ??
      sub.price_min ??
      null;

    return {
      id: ps.sub_service_id || sub.id || '',
      name: sub.name || 'خدمة',
      serviceName: sub.service_name || provider.service_type || 'خدمات',
      duration: sub.duration || ps.duration_min || null,
      price
    };
  }).filter(Boolean);
}


// ============================================
// Ratings
// ============================================

function calculateRating(reviews) {
  const valid = reviews.filter(r => {
    const rating = Number(r.rating);
    return Number.isFinite(rating) && rating >= 1 && rating <= 5;
  });

  if (!valid.length) {
    return {
      count: 0,
      average: 0
    };
  }

  const sum = valid.reduce(
    (total, review) => total + Number(review.rating),
    0
  );

  return {
    count: valid.length,
    average: sum / valid.length
  };
}

function renderStars(rating) {
  const rounded = Math.round(rating);

  return '★'.repeat(rounded) + '☆'.repeat(5 - rounded);
}


// ============================================
// Render areas
// ============================================

function renderAreas(areas) {
  if (!areas.length) {
    return '<span class="muted-text">لم يتم تحديد المناطق بعد</span>';
  }

  const visibleAreas = areas.slice(0, 6);
  const remainingAreas = areas.slice(6);

  const chips = list => list.map(area =>
    `<span class="area-chip">
      <i class="fas fa-location-dot"></i>
      ${esc(area.name)}
    </span>`
  ).join('');

  if (!remainingAreas.length) {
    return chips(visibleAreas);
  }

  return `
    <div class="areas-chips">
      ${chips(visibleAreas)}
      <div class="areas-extra" hidden>
        ${chips(remainingAreas)}
      </div>
    </div>
    <button type="button" class="areas-toggle"
      onclick="toggleProfileAreas(this)">
      عرض المزيد (${remainingAreas.length})
    </button>
  `;
}

// ============================================
// Render services
// ============================================

function renderServices(services, provider) {
  if (!services.length) {
    return `
      <div class="empty-state">
        لم يحدد مقدم الخدمة خدماته التفصيلية بعد.
      </div>
    `;
  }

  const groups = {};

  services.forEach(service => {
    const group = service.serviceName || 'الخدمات';

    if (!groups[group]) groups[group] = [];

    groups[group].push(service);
  });

  return Object.entries(groups).map(([groupName, items]) => `
    <section class="service-group">
      <h3>${esc(groupName)}</h3>

      <div class="service-list">
        ${items.map(service => `
          <div class="service-item">
            <div class="service-info">
              <div class="service-name">${esc(service.name)}</div>

              ${service.duration ? `
                <div class="service-duration">
                  <i class="far fa-clock"></i>
                  ${esc(String(service.duration))}
                </div>
              ` : ''}
            </div>

            <div class="service-action">
              <div class="service-price">
                ${formatPrice(service.price)}
                <small>ج.م</small>
              </div>

              ${provider.is_available ? `
                <button
                  class="service-book-btn"
                  type="button"
                  data-book-service="${esc(service.name)}">
                  احجز
                </button>
              ` : `
                <span class="unavailable-label">غير متاح</span>
              `}
            </div>
          </div>
        `).join('')}
      </div>
    </section>
  `).join('');
}


// ============================================
// Render reviews
// ============================================

function renderReviews(reviews) {
  if (!reviews.length) {
    return `
      <div class="empty-state">
        <div class="empty-icon">☆</div>
        لا توجد تقييمات معتمدة حتى الآن.
      </div>
    `;
  }

  return reviews.map(review => {
    const rating = Math.max(
      1,
      Math.min(5, Number(review.rating) || 0)
    );

    const date = review.created_at
      ? new Date(review.created_at).toLocaleDateString('ar-EG')
      : '';

    return `
      <article class="review-card">
        <div class="review-top">
          <div class="review-client">
            <span class="review-avatar">
              <i class="fas fa-user"></i>
            </span>

            <div>
              <strong>${esc(review.client_name || 'عميل')}</strong>
              ${date ? `<small>${esc(date)}</small>` : ''}
            </div>
          </div>

          <div class="review-stars" aria-label="${rating} من 5">
            ${renderStars(rating)}
          </div>
        </div>

        ${review.text ? `
          <p class="review-text">${esc(review.text)}</p>
        ` : ''}
      </article>
    `;
  }).join('');
}


// ============================================
// Page handler
// ============================================

module.exports = async function handler(req, res) {
  try {
    const slug = Array.isArray(req.query.slug)
      ? req.query.slug[0]
      : req.query.slug || '';

   // Snapshot first
const snapshot = await fetchPublicSnapshot();

let providerId = extractProviderId(slug);
let providerPool = snapshot
  ? snapshot.providers.filter(p => p.status === 'active')
  : [];

let matchedProvider = null;

// Old URL: UUID is still available
if (providerId) {
  matchedProvider = providerPool.find(
    p => String(p.id).toLowerCase() === providerId.toLowerCase()
  ) || null;
}

// New URL: match the readable slug
if (!providerId) {
  const decodedSlug = safeDecode(slug).trim();

  matchedProvider = providerPool.find(provider =>
    normalizeArabic(buildProviderSlug(provider, providerPool)) ===
normalizeArabic(decodedSlug)
  ) || null;

  // Database fallback if Snapshot has no match
  if (!matchedProvider) {
    const providersResult = await supaFetch(
      'public_providers?select=id,name,service_type,grade,specialty,status&status=eq.active'
    );

    if (providersResult.ok) {
      providerPool = providersResult.data;

      matchedProvider = providerPool.find(provider =>
        normalizeArabic(buildProviderSlug(provider, providerPool)) ===
normalizeArabic(decodedSlug)
      ) || null;
    }
  }

  if (matchedProvider) {
    providerId = String(matchedProvider.id);
  }
}

if (!providerId) {
  return res.status(404).send('مقدم الخدمة غير موجود');
}

let data = snapshot && matchedProvider
  ? getProviderData(snapshot, providerId)
  : null;

// Database fallback
if (!data) {
  data = await fetchProviderFromDatabase(providerId);
}

  if (!data || !data.provider) {
  return res.status(404).send('مقدم الخدمة غير موجود');
}

// Refresh reviews from Supabase when using Snapshot
if (data.source === 'snapshot') {
  const freshReviews = await supaFetch(
    `reviews?select=provider_id,client_name,rating,text,created_at&provider_id=eq.${encodeURIComponent(providerId)}&is_approved=eq.true&order=created_at.desc&limit=10`
  );

  if (freshReviews.ok) {
    data.reviews = freshReviews.data;
  }
}

const provider = data.provider;

    const services = buildProviderServices(data);
    const rating = calculateRating(data.reviews);

    const areas = data.areas
      .map(area => ({
        name: String(area.name || '').trim()
      }))
      .filter(area => area.name);

    const photoUrl = safePhotoUrl(provider.photo_url);

    const providerName = provider.name || 'مقدم الخدمة';
    const serviceType = provider.service_type || 'خدمات طبية منزلية';
    const specialty = provider.specialty || serviceType;
    const grade = provider.grade || '';
    const available = provider.is_available === true;
    const displayName = serviceType === 'كشف منزلي'
  ? (/^(د\.?\s*)/.test(providerName) ? providerName : `د. ${providerName}`)
  : providerName;

    const canonicalSlug = buildProviderSlug(
  provider,
  providerPool.length ? providerPool : [provider]
);

const canonicalUrl =
  `${BASE_URL}/مقدم-الخدمة/${encodeURIComponent(canonicalSlug)}`;

// Redirect old or non-canonical URLs to the new URL
const currentSlug = safeDecode(slug).trim();

if (currentSlug !== canonicalSlug) {
  return res.redirect(301, canonicalUrl);
}
    
    const pageTitle = `${displayName} - ${grade} ${specialty} | ملاذ`;

    const pageDescription =
      `تعرف على ${displayName}، ${grade} ${specialty}.`
      + ` استعرض الخدمات والأسعار والمناطق المتاحة، واحجز من خلال تطبيق ملاذ بسهولة.`;

    const photoHtml = photoUrl
      ? `<img src="${esc(photoUrl)}" alt="${esc(providerName)}" class="provider-photo">`
      : `<div class="provider-photo-placeholder">
           <i class="fas fa-user-doctor"></i>
         </div>`;

    const booking = getBookingPartial();

    // Structured data
    const schemaObj = {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      name: pageTitle,
      description: pageDescription,
      url: canonicalUrl,
      inLanguage: 'ar-EG',
      mainEntity: {
        '@type': 'Person',
        name: providerName,
        jobTitle: [grade, specialty].filter(Boolean).join(' '),
        image: photoUrl || undefined,
        description: provider.bio || undefined
      }
    };

    if (rating.count > 0) {
      schemaObj.mainEntity.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Number(rating.average.toFixed(1)),
        reviewCount: rating.count,
        bestRating: 5,
        worstRating: 1
      };
    }

    const schema = safeJson(schemaObj);
const breadcrumbSchema = safeJson({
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
      name: 'مقدمو الخدمة',
      item: `${BASE_URL}/مقدمو-الخدمة`
    },
    {
      '@type': 'ListItem',
      position: 3,
      name: providerName,
      item: canonicalUrl
    }
  ]
});
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">

<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(pageDescription)}">
<link rel="canonical" href="${esc(canonicalUrl)}">
<meta name="robots" content="index,follow">

<meta property="og:type" content="profile">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(pageDescription)}">
<meta property="og:url" content="${esc(canonicalUrl)}">
${photoUrl ? `<meta property="og:image" content="${esc(photoUrl)}">` : ''}

<script type="application/ld+json">${schema}</script>
<script type="application/ld+json">${breadcrumbSchema}</script>

<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&family=Tajawal:wght@400;500;700;800;900&display=swap" rel="stylesheet">

<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">

<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js" defer></script>
<script>
window.addEventListener('load',()=>{
  if(typeof emailjs!=='undefined') {
    emailjs.init('P2Xy0_OBIWdVXk1gE');
  }
});
</script>

<style>
*,*::before,*::after{
  box-sizing:border-box;
  margin:0;
  padding:0;
}

:root{
  --dark:#1e2c2f;
  --accent:#c9a84c;
  --bg:#f5f2ec;
  --white:#fff;
  --text:#1e2c2f;
  --muted:#7a8c90;
  --border:#e0dcd4;
  --green:#22a06b;
}

html{
  scroll-behavior:smooth;
}

body{
  font-family:'Cairo',sans-serif;
  background:var(--bg);
  color:var(--text);
  min-height:100vh;
  padding-bottom:90px;
}

button{
  font-family:'Cairo',sans-serif;
}

/* NAVBAR */

nav{
  position:sticky;
  top:0;
  z-index:100;
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding:0 6%;
  height:68px;
  background:rgba(30,44,47,.97);
  backdrop-filter:blur(14px);
  border-bottom:1px solid rgba(201,168,76,.15);
}

.nav-logo{
  display:flex;
  align-items:baseline;
  gap:8px;
  text-decoration:none;
}

.nav-logo-ar{
  font-family:'Tajawal',sans-serif;
  font-size:27px;
  font-weight:900;
  color:#fff;
}

.nav-logo-en{
  color:var(--accent);
  font-size:9px;
  font-weight:700;
  letter-spacing:4px;
}

.nav-links{
  display:flex;
  gap:28px;
}

.nav-links a{
  color:rgba(255,255,255,.65);
  text-decoration:none;
  font-size:13px;
  font-weight:600;
}

.nav-links a:hover{
  color:var(--accent);
}

.nav-cta{
  border:0;
  border-radius:10px;
  background:var(--accent);
  color:var(--dark);
  padding:10px 20px;
  font-weight:800;
  font-size:13px;
  cursor:pointer;
}

/* BREADCRUMB */

.breadcrumb{
  max-width:1000px;
  margin:22px auto;
  padding:0 20px;
  display:flex;
  gap:8px;
  align-items:center;
  flex-wrap:wrap;
  color:var(--muted);
  font-size:12px;
}

.breadcrumb a{
  color:var(--muted);
  text-decoration:none;
}

.breadcrumb a:hover{
  color:var(--accent);
}

/* MAIN */

.profile-container{
  max-width:1000px;
  margin:0 auto 50px;
  padding:0 20px;
}

/* PROFILE HERO */

.profile-hero{
  background:var(--dark);
  color:#fff;
  border-radius:22px;
  padding:30px;
  position:relative;
  overflow:hidden;
  box-shadow:0 12px 35px rgba(30,44,47,.12);
}

.profile-hero::before{
  content:'';
  position:absolute;
  width:340px;
  height:340px;
  border-radius:50%;
  background:rgba(201,168,76,.055);
  top:-220px;
  left:-100px;
}

.profile-top{
  position:relative;
  display:flex;
  align-items:flex-start;
  gap:22px;
}

.provider-photo,
.provider-photo-placeholder{
  width:116px;
  height:116px;
  border-radius:22px;
  object-fit:cover;
  flex-shrink:0;
  border:3px solid rgba(255,255,255,.16);
}

.provider-photo-placeholder{
  display:flex;
  align-items:center;
  justify-content:center;
  background:rgba(255,255,255,.09);
  font-size:44px;
  color:rgba(255,255,255,.65);
}

.profile-info{
  flex:1;
  min-width:0;
}

.profile-name{
  font-family:'Tajawal',sans-serif;
  font-size:27px;
  line-height:1.4;
  font-weight:900;
  overflow-wrap:anywhere;
}

.profile-specialty{
  margin-top:5px;
  color:rgba(255,255,255,.65);
  font-size:14px;
}

.grade-badge{
  display:inline-block;
  background:rgba(201,168,76,.16);
  color:var(--accent);
  border:1px solid rgba(201,168,76,.28);
  padding:4px 12px;
  border-radius:30px;
  font-size:12px;
  font-weight:800;
  margin-left:7px;
}

.profile-rating{
  margin-top:12px;
  color:var(--accent);
  font-size:17px;
}

.profile-rating small{
  color:rgba(255,255,255,.55);
  font-size:12px;
  margin-right:5px;
}

.new-provider{
  color:rgba(255,255,255,.55);
  font-size:13px;
}

.availability{
  display:inline-flex;
  align-items:center;
  gap:7px;
  margin-top:13px;
  padding:6px 12px;
  border-radius:30px;
  font-size:12px;
  font-weight:700;
}

.availability.available{
  color:#72e0a8;
  background:rgba(34,160,107,.13);
}

.availability.unavailable{
  color:#d3b8b8;
  background:rgba(255,255,255,.08);
}

/* QUICK DETAILS */

.quick-details{
  position:relative;
  display:flex;
  flex-wrap:wrap;
  gap:10px;
  margin-top:24px;
  padding-top:20px;
  border-top:1px solid rgba(255,255,255,.1);
}

.detail-chip{
  display:flex;
  align-items:center;
  gap:8px;
  padding:8px 13px;
  border-radius:10px;
  background:rgba(255,255,255,.07);
  color:rgba(255,255,255,.78);
  font-size:12px;
}

.detail-chip i{
  color:var(--accent);
}

/* CONTENT SECTIONS */

.profile-section{
  margin-top:24px;
  padding:25px;
  background:#fff;
  border:1px solid var(--border);
  border-radius:18px;
  box-shadow:0 5px 20px rgba(30,44,47,.035);
}

.section-title{
  display:flex;
  align-items:center;
  gap:10px;
  color:var(--dark);
  font-size:18px;
  font-weight:900;
  margin-bottom:18px;
}

.section-title i{
  color:var(--accent);
  font-size:17px;
}

.bio-text{
  color:#647579;
  font-size:14px;
  line-height:2;
  white-space:pre-line;
}

/* AREAS */

.areas-list{
  display:flex;
  flex-wrap:wrap;
  gap:9px;
}

.area-chip{
  display:inline-flex;
  align-items:center;
  gap:6px;
  padding:8px 13px;
  border-radius:30px;
  background:#f5f2ec;
  border:1px solid var(--border);
  color:#526367;
  font-size:12px;
  font-weight:600;
}

.area-chip i{
  color:var(--accent);
}
.areas-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.areas-extra {
  display: contents;
}

.areas-extra[hidden] {
  display: none;
}

.areas-toggle {
  margin-top: 12px;
  padding: 6px 14px;
  border: 1px solid var(--accent);
  border-radius: 20px;
  background: transparent;
  color: var(--accent);
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

/* SERVICES */

.service-group{
  margin-bottom:20px;
}

.service-group:last-child{
  margin-bottom:0;
}

.service-group h3{
  font-size:13px;
  color:var(--muted);
  font-weight:800;
  margin-bottom:10px;
}

.service-list{
  display:flex;
  flex-direction:column;
  gap:10px;
}

.service-item{
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:15px;
  padding:15px;
  background:#faf9f6;
  border:1px solid var(--border);
  border-radius:13px;
}

.service-info{
  min-width:0;
}

.service-name{
  font-size:14px;
  font-weight:800;
  color:var(--dark);
}

.service-duration{
  margin-top:5px;
  color:var(--muted);
  font-size:11px;
}

.service-action{
  display:flex;
  align-items:center;
  gap:12px;
  flex-shrink:0;
}

.service-price{
  color:var(--dark);
  font-size:17px;
  font-weight:900;
  white-space:nowrap;
}

.service-price small{
  font-size:11px;
  font-weight:500;
  color:var(--muted);
}

.service-book-btn{
  background:var(--dark);
  color:#fff;
  border:0;
  border-radius:9px;
  padding:8px 15px;
  font-size:12px;
  font-weight:700;
  cursor:pointer;
}

.service-book-btn:hover{
  background:#31464a;
}

.unavailable-label{
  color:#999;
  font-size:11px;
}

/* REVIEWS */

.review-list{
  display:flex;
  flex-direction:column;
  gap:12px;
}

.review-card{
  padding:15px;
  border-radius:13px;
  background:#faf9f6;
  border:1px solid var(--border);
}

.review-top{
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:12px;
}

.review-client{
  display:flex;
  align-items:center;
  gap:10px;
}

.review-avatar{
  width:38px;
  height:38px;
  border-radius:50%;
  background:#e9e5dc;
  display:flex;
  align-items:center;
  justify-content:center;
  color:#738184;
}

.review-client strong{
  display:block;
  font-size:12px;
  color:var(--dark);
}

.review-client small{
  display:block;
  color:var(--muted);
  font-size:10px;
  margin-top:2px;
}

.review-stars{
  color:var(--accent);
  font-size:14px;
  white-space:nowrap;
}

.review-text{
  margin-top:12px;
  font-size:13px;
  line-height:1.8;
  color:#647579;
  white-space:pre-line;
}

/* EMPTY */

.empty-state{
  padding:25px 15px;
  text-align:center;
  color:var(--muted);
  font-size:13px;
  background:#faf9f6;
  border-radius:12px;
  border:1px dashed var(--border);
}

.empty-icon{
  font-size:30px;
  color:var(--accent);
  margin-bottom:8px;
}

.muted-text{
  color:var(--muted);
  font-size:12px;
}

/* BOOKING CTA */

.booking-bottom{
  margin-top:24px;
  background:var(--dark);
  border-radius:18px;
  padding:22px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:18px;
  color:#fff;
}

.booking-bottom h2{
  font-size:17px;
  font-weight:800;
}

.booking-bottom p{
  color:rgba(255,255,255,.55);
  font-size:12px;
  margin-top:5px;
}

.main-book-btn{
  background:var(--accent);
  color:var(--dark);
  border:0;
  border-radius:12px;
  padding:13px 24px;
  font-size:14px;
  font-weight:900;
  cursor:pointer;
  white-space:nowrap;
}

.main-book-btn:disabled{
  background:#777;
  color:#ddd;
  cursor:not-allowed;
}

/* FOOTER */

footer{
  background:#161f22;
  padding:35px 20px;
  text-align:center;
  color:rgba(255,255,255,.45);
  font-size:12px;
}

.footer-logo{
  font-family:'Tajawal',sans-serif;
  color:#fff;
  font-size:27px;
  font-weight:900;
  margin-bottom:8px;
}

.footer-links{
  display:flex;
  justify-content:center;
  flex-wrap:wrap;
  gap:18px;
  margin:18px 0;
}

.footer-links a{
  color:rgba(255,255,255,.55);
  text-decoration:none;
}

.footer-links a:hover{
  color:var(--accent);
}

/* FIXED MOBILE BOOKING */

.mobile-booking{
  display:none;
  position:fixed;
  bottom:0;
  left:0;
  right:0;
  z-index:90;
  padding:12px 16px calc(12px + env(safe-area-inset-bottom));
  background:rgba(255,255,255,.97);
  border-top:1px solid var(--border);
  box-shadow:0 -5px 20px rgba(0,0,0,.07);
}

.mobile-booking button{
  width:100%;
  background:var(--dark);
  color:#fff;
  border:0;
  border-radius:12px;
  padding:14px;
  font-size:14px;
  font-weight:800;
  cursor:pointer;
}

.mobile-booking button:disabled{
  background:#aaa;
  cursor:not-allowed;
}

/* RESPONSIVE */

@media(max-width:720px){
  nav{
    height:60px;
    padding:0 16px;
  }

  .nav-links{
    display:none;
  }

  .nav-cta{
    padding:8px 13px;
    font-size:12px;
  }

  .breadcrumb{
    margin:17px auto;
  }

  .profile-container{
    padding:0 12px;
    margin-bottom:30px;
  }

  .profile-hero{
    padding:20px;
    border-radius:17px;
  }

  .profile-top{
    gap:14px;
  }

  .provider-photo,
  .provider-photo-placeholder{
    width:84px;
    height:84px;
    border-radius:16px;
  }

  .provider-photo-placeholder{
    font-size:32px;
  }

  .profile-name{
    font-size:20px;
  }

  .profile-specialty{
    font-size:12px;
  }

  .profile-section{
    padding:19px 15px;
    margin-top:15px;
  }

  .section-title{
    font-size:16px;
  }

  .service-item{
    padding:12px 10px;
    gap:8px;
  }

  .service-name{
    font-size:12px;
  }

  .service-action{
    gap:8px;
  }

  .service-price{
    font-size:14px;
  }

  .service-book-btn{
    padding:7px 10px;
  }

  .booking-bottom{
    display:none;
  }

  .mobile-booking{
    display:block;
  }

  body{
    padding-bottom:85px;
  }
}

@media(max-width:380px){
  .profile-top{
    gap:10px;
  }

  .provider-photo,
  .provider-photo-placeholder{
    width:70px;
    height:70px;
  }

  .profile-name{
    font-size:18px;
  }

  .service-action{
    flex-direction:column;
    align-items:flex-end;
  }
}

/* Booking modal CSS injected at runtime */
__BOOKING_CSS__
.profile-stats {
  display: flex;
  gap: 12px;
  margin-top: 14px;
  width: 100%;
  direction: rtl;
}

.profile-stat {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 12px;
  background: rgba(255,255,255,.07);
  border: 1px solid rgba(201,168,76,.25);
  border-radius: 12px;
  color: #fff;
  min-width: 0;
}
.profile-stat i {
  font-size: 19px;
  color: var(--accent);
}

.profile-stat span {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  font-size: 11px;
  color: rgba(255,255,255,.65);
  white-space: nowrap;
}

.profile-stat strong {
  font-size: 18px;
  font-weight: 900;
  color: #fff;
}
@media (max-width: 480px) {
  .profile-stats {
    gap: 8px;
  }

  .profile-stat {
    padding: 10px 7px;
    gap: 7px;
  }

  .profile-stat i {
    font-size: 16px;
  }

  .profile-stat strong {
    font-size: 16px;
  }

  .profile-stat span {
    font-size: 10px;
  }
}
</style>
</head>

<body>

<nav>
  <a class="nav-logo" href="/">
    <span class="nav-logo-ar">ملاذ</span>
    <span class="nav-logo-en">MALAAZ</span>
  </a>

  <div class="nav-links">
    <a href="/">الرئيسية</a>
    <a href="/مقدمو-الخدمة">مقدمو الخدمة</a>
    <a href="/blog.html">المقالات</a>
    <a href="/faq.html">الأسئلة الشائعة</a>
  </div>

  <button class="nav-cta" type="button" onclick="openProfileBooking()">
    احجز الآن
    <i class="fas fa-arrow-left"></i>
  </button>
</nav>


<div class="breadcrumb">
  <a href="/">الرئيسية</a>
  <span>/</span>
  <a href="/مقدمو-الخدمة">مقدمو الخدمة</a>
  <span>/</span>
  <span>${esc(providerName)}</span>
</div>


<main class="profile-container">

  <section class="profile-hero">

    <div class="profile-top">

      ${photoHtml}

      <div class="profile-info">

        <h1 class="profile-name">${esc(providerName)}</h1>

        <div class="profile-specialty">
          ${grade ? `<span class="grade-badge">${esc(grade)}</span>` : ''}
          ${esc(specialty)}
        </div>

        <div class="profile-rating">
          ${rating.count > 0
            ? `${renderStars(rating.average)}
               <small>${rating.average.toFixed(1)} (${rating.count} تقييم)</small>`
            : `<span class="new-provider">لا توجد تقييمات حتى الآن</span>`
          }
        </div>

        <div class="availability ${available ? 'available' : 'unavailable'}">
          <i class="fas ${available ? 'fa-circle-check' : 'fa-circle-minus'}"></i>
          ${available ? 'متاح لاستقبال الحجوزات' : 'غير متاح حالياً'}
        </div>
<div class="profile-stats" id="profileStats" style="display:none;">
  <div class="profile-stat">
    <i class="fas fa-eye"></i>
    <span><strong id="profileViews">0</strong> مشاهدة</span>
  </div>

  <div class="profile-stat">
    <i class="fas fa-calendar-check"></i>
    <span><strong id="profileBookings">0</strong> حجز مكتمل</span>
  </div>
</div>
      </div>
    </div>

    <div class="quick-details">

      <div class="detail-chip">
        <i class="fas fa-stethoscope"></i>
        ${esc(serviceType)}
      </div>

      ${provider.experience ? `
        <div class="detail-chip">
          <i class="fas fa-award"></i>
          ${esc(String(provider.experience))} سنة خبرة
        </div>
      ` : ''}

      <div class="detail-chip">
        <i class="fas fa-location-dot"></i>
        ${areas.length} منطقة تغطية
      </div>

    </div>

  </section>


  ${provider.bio ? `
    <section class="profile-section">
      <h2 class="section-title">
        <i class="fas fa-user-doctor"></i>
        نبذة عن مقدم الخدمة
      </h2>

      <p class="bio-text">${esc(provider.bio)}</p>
    </section>
  ` : ''}


  <section class="profile-section">
    <h2 class="section-title">
      <i class="fas fa-list-check"></i>
      الخدمات والأسعار
    </h2>

    ${renderServices(services, provider)}
  </section>


  <section class="profile-section">
    <h2 class="section-title">
      <i class="fas fa-map-location-dot"></i>
      مناطق التغطية
    </h2>

    <div class="areas-list">
      ${renderAreas(areas)}
    </div>
  </section>


  <section class="profile-section">
    <h2 class="section-title">
      <i class="fas fa-star"></i>
      آراء العملاء
      ${rating.count ? `<span style="font-size:12px;color:var(--muted);font-weight:500">(${rating.count})</span>` : ''}
    </h2>

    <div class="review-list">
      ${renderReviews(data.reviews)}
    </div>
  </section>


  <section class="booking-bottom">
    <div>
      <h2>جاهز لحجز خدمتك؟</h2>
      <p>اختار الخدمة المناسبة وحدد موعدك مع مقدم الخدمة.</p>
    </div>

    <button
      class="main-book-btn"
      type="button"
      onclick="openProfileBooking()"
      ${available ? '' : 'disabled'}>
      ${available ? 'احجز مع مقدم الخدمة' : 'غير متاح حالياً'}
      <i class="fas fa-arrow-left"></i>
    </button>
  </section>

</main>


<div class="mobile-booking">
  <button
    type="button"
    onclick="openProfileBooking()"
    ${available ? '' : 'disabled'}>
    ${available ? 'احجز مع مقدم الخدمة' : 'غير متاح حالياً'}
    <i class="fas fa-arrow-left"></i>
  </button>
</div>


<footer>
  <div class="footer-logo">ملاذ</div>

   رعاية طبية منزلية متكاملة

  <div class="footer-links">
    <a href="/">الرئيسية</a>
    <a href="/مقدمو-الخدمة">مقدمو الخدمة</a>
    <a href="/faq.html">الأسئلة الشائعة</a>
    <a href="/privacy.html">سياسة الخصوصية</a>
  </div>

  <div>© ${new Date().getFullYear()} ملاذ — جميع الحقوق محفوظة</div>
</footer>


<!-- Booking modal -->
__BOOKING_HTML__


<script>
const SUPABASE_URL = '${SUPABASE_URL}';
const SUPABASE_KEY = '${SUPABASE_KEY}';

let sb;

try {
  sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} catch(e) {
  sb = null;
}

// Booking JS compatibility
let allDocs = [];

function sanitize(value) {
  return String(value || '')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeNum(value) {
  const number = parseFloat(value);
  return Number.isFinite(number) ? number : null;
}

async function loadSiteContentForIndex() {}
function updateSEO() {}
function updateSchemaRating() {}
function setMeta() {}


// Booking modal JS injected at runtime
__BOOKING_JS__


// Provider data passed without email or phone.
const profileProvider = {
  id: ${safeJson(String(provider.id))},
  name: ${safeJson(providerName)},
  service_type: ${safeJson(serviceType)},
  grade: ${safeJson(grade)},
  areas: ${safeJson(getProviderAreas(provider))},
  is_available: ${available}
};

// Load only the provider's active coverage areas.
async function loadAreas() {
  if (!sb) return;

  try {
    const { data, error } = await sb
      .from('coverage_areas')
      .select('name,city')
      .eq('is_active', true)
      .order('city')
      .order('name');

    if (error || !data) return;

    const areaSelect = document.getElementById('bm-area');
    if (!areaSelect) return;

    const normalizeAreaName = value =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');

const providerAreas = new Set(
  (profileProvider.areas || []).map(normalizeAreaName)
);

window.bmAreaData = data.filter(area =>
  providerAreas.has(normalizeAreaName(area.name))
);

    areaSelect.innerHTML = '<option value="">اختر المنطقة *</option>';

    window.bmAreaData.forEach(area => {
      const option = document.createElement('option');
      option.value = area.name;
      option.textContent = area.name + ' — ' + area.city;
      areaSelect.appendChild(option);
    });

    const searchInput = document.getElementById('bm-area-search');

    if (searchInput) {
      searchInput.oninput = renderBmAreaOptions;
    }

    areaSelect.onchange = () => {
      const label = document.getElementById('bm-area-label');
      if (label) {
        label.textContent = areaSelect.value || 'اختر المنطقة *';
      }
    };

    renderBmAreaOptions();

  } catch (e) {
    console.error('Provider areas loading error:', e);
  }
}
loadAreas();

// Load provider profile statistics
(async function loadProfileStats() {
  const storageKey = 'malaaz_profile_view_' + profileProvider.id;

  function displayStats(stats) {
    document.getElementById('profileViews').textContent =
      Number(stats.views_count || 0).toLocaleString('ar-EG');

    document.getElementById('profileBookings').textContent =
      Number(stats.completed_bookings || 0).toLocaleString('ar-EG');

    document.getElementById('profileStats').style.display = 'flex';
  }

  try {
    const cached = sessionStorage.getItem(storageKey);

    if (cached) {
      displayStats(JSON.parse(cached));
      return;
    }

    const response = await fetch(
      ${safeJson(SUPABASE_URL)} + '/rest/v1/rpc/track_provider_profile_view',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': ${safeJson(SUPABASE_KEY)},
          'Authorization': 'Bearer ' + ${safeJson(SUPABASE_KEY)}
        },
        body: JSON.stringify({
          p_provider_id: profileProvider.id
        })
      }
    );

    if (!response.ok) throw new Error('Stats request failed');

    const result = await response.json();
    const stats = Array.isArray(result) ? result[0] : result;

    if (!stats) return;

    sessionStorage.setItem(storageKey, JSON.stringify(stats));
    displayStats(stats);

  } catch (error) {
    console.error('Profile stats error:', error);
  }
})();

function openProfileBooking() {
  if (!profileProvider.is_available) return;

  openProviderBooking({
    id: profileProvider.id,
    name: profileProvider.name,
    service_type: profileProvider.service_type,
    grade: profileProvider.grade
  });
}


// Service-specific booking buttons
document.querySelectorAll('[data-book-service]').forEach(button => {
  button.addEventListener('click', () => {
    if (!profileProvider.is_available) return;

    openProviderBooking({
      id: profileProvider.id,
      name: profileProvider.name,
      service_type: profileProvider.service_type,
      grade: profileProvider.grade,
      sub: button.dataset.bookService
    });
  });
});
function toggleProfileAreas(button) {
  const extra = button.previousElementSibling.querySelector('.areas-extra');
  const isHidden = extra.hidden;

  extra.hidden = !isHidden;

  button.textContent = isHidden
    ? 'عرض أقل'
    : 'عرض المزيد (' + extra.children.length + ')';
}

</script>

</body>
</html>`;


    // Inject the existing booking modal partial.
    const finalHtml = html
      .replace('__BOOKING_CSS__', booking.css)
      .replace('__BOOKING_HTML__', booking.html)
      .replace('__BOOKING_JS__', booking.js);

    const buffer = Buffer.from(finalHtml, 'utf8');

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=180, s-maxage=900',
      'Content-Length': buffer.length
    });

    return res.end(buffer);

  } catch (error) {
    console.error('Provider profile error:', error);

    return res
      .status(500)
      .send('حدث خطأ أثناء تحميل صفحة مقدم الخدمة');
  }
};
