// Only consent, its short deadline and an allowlisted channel cross origins.
// The fragment is consumed on entry and never appears in HTTP requests.
(() => {
  const app = new URL(document.currentScript.dataset.app).origin;
  const endpoint = document.currentScript.dataset.events;
  const key = 'readycv.visit';
  const lifetime = 30 * 60 * 1000;
  const original = new WeakMap();
  let visit;

  function allowed() {
    try {
      const saved = JSON.parse(localStorage.getItem('readycv_cookie_consent_v2'));
      const age = Date.now() - saved.t;
      return saved.v === 'granted' && age >= 0 && age < 365 * 86400000;
    } catch { return false; }
  }

  function channel() {
    const params = new URLSearchParams(location.search);
    const source = params.get('utm_source')?.trim().toLowerCase();
    if (source) {
      const aliases = {ig:'instagram',fb:'facebook',tt:'tiktok',instagram:'instagram',facebook:'facebook',
                       tiktok:'tiktok',google:'google',direct:'direct'};
      return Object.hasOwn(aliases,source) ? aliases[source] : 'unknown';
    }
    if (params.has('gclid') || params.has('gbraid') || params.has('wbraid')) return 'google';
    if (params.has('ttclid')) return 'tiktok';
    if (!document.referrer) return params.has('fbclid') || params.has('utm_campaign') ? 'unknown' : 'direct';
    let host;
    try { host = new URL(document.referrer).hostname; } catch { return 'unknown'; }
    if (host === location.hostname) return 'unknown';
    for (const domain of ['tiktok.com','instagram.com','facebook.com','google.no','google.com']) {
      if (host === domain || host.endsWith('.' + domain)) return domain.split('.')[0];
    }
    return 'unknown';
  }

  function record(step) {
    if (!visit || !allowed() || visit.sent.includes(step)) return;
    visit.sent.push(step);
    try { sessionStorage.setItem(key, JSON.stringify(visit)); } catch {}
    fetch(endpoint, {
      method:'POST', credentials:'omit', referrerPolicy:'no-referrer', keepalive:true,
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({visit:visit.id, source:visit.source, step})
    }).catch(()=>{});
  }

  function sync() {
    try {
      if (!allowed()) {
        visit = null;
        sessionStorage.removeItem(key);
      } else {
        const now = Date.now();
        const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
        const source = channel();
        if (saved && Array.isArray(saved.sent) && saved.until > now && (!location.search || saved.source === source)) visit = saved;
        else visit = {id:crypto.randomUUID(), source, until:now+lifetime, sent:[]};
        record('visit');
      }
    } catch { visit = null; }
    // Change the actual links for keyboard navigation and context menus too.
    for (const a of document.links) {
      if (!original.has(a)) original.set(a, a.href);
      let url;
      try { url = new URL(original.get(a)); } catch { continue; }
      if (url.origin !== app) continue;
      a.removeAttribute('target');
      const hash = new URLSearchParams(url.hash.slice(1));
      const slug = a.dataset.article || (a.closest('article') && location.pathname.split('/')[2]);
      if (['cv-mal','cv-generator','cv-uten-erfaring','norwegian-cv-template','cv-norway-no-experience'].includes(slug)) {
        hash.set('go','create');
      }
      if (visit) {
        if (slug && /^[a-z0-9-]{1,120}$/.test(slug)) {
          url.searchParams.set('utm_source','readycvapp');
          url.searchParams.set('utm_medium','artikkel');
          url.searchParams.set('utm_campaign',slug);
        }
        hash.set('source',visit.source);
        hash.set('consent','yes');
        hash.set('until',String(visit.until));
      } else {
        url.search = '';
        hash.set('consent','off');
      }
      url.hash = hash.toString();
      a.href = url.href;
      a.referrerPolicy = 'origin';
    }
  }

  window.readycvTrackingAllowed = allowed;
  window.addEventListener('storage', event => {
    if (event.key === 'readycv_cookie_consent_v2') sync();
  });
  window.addEventListener('pageshow', sync);
  document.addEventListener('DOMContentLoaded', sync);
  for (const name of ['accept','reject']) {
    const choose = window.readycvConsent[name];
    window.readycvConsent[name] = () => { choose(); sync(); };
  }
  document.addEventListener('click', e => {
    const link = e.target.closest('a[href]');
    if (!link || e.defaultPrevented) return;
    if (!visit || Date.now() >= visit.until || !allowed()) sync();
    const url = new URL(link.href);
    const step = url.origin === app ? 'web' : url.host === 'play.google.com' ? 'play' : null;
    if (step && allowed()) {
      record(step);
      gtag('event', 'readycv_' + step + '_click', { transport_type:'beacon' });
    }
  }, true);
})();