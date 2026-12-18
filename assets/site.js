(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) {
    if (n === null || n === undefined || n === '') return '-';
    const num = Number(n);
    if (isNaN(num)) return '-';
    return num.toLocaleString('id-ID');
  }
  async function getJSON(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' untuk ' + url);
    return res.json();
  }
  let catalogPromise = null;
  function catalog() {
    if (!catalogPromise) catalogPromise = getJSON('./v1/catalog.json');
    return catalogPromise;
  }
  function markNav() {
    const page = document.body.getAttribute('data-page');
    if (!page) return;
    const links = document.querySelectorAll('.site-nav a');
    for (const a of links) {
      if (a.getAttribute('data-nav') === page) a.setAttribute('aria-current', 'page');
    }
  }
  // Angka count-up saat terlihat (hormati reduced-motion).
  function countUp(el, target, suffix) {
    suffix = suffix || '';
    if (!el || typeof target !== 'number' || isNaN(target)) { if (el) el.textContent = '-'; return; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = fmt(Math.round(target)) + suffix; return;
    }
    const dur = 1100, t0 = performance.now();
    function frame(t) {
      const p = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(Math.round(target * eased)) + suffix;
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  // Tanggal kesegaran data di footer, dari katalog (gagal diam-diam saat offline).
  function loadFreshness() {
    const el = $('ft-date');
    if (!el) return;
    catalog().then(function (c) {
      el.textContent = 'Data ' + String(c.generated_at || '').slice(0, 10);
    }).catch(function () {});
  }
  // Tombol salin di setiap <pre> (kecuali konsol yang punya tombol sendiri).
  function initCopy() {
    document.querySelectorAll('main pre').forEach(function (pre) {
      if (pre.closest('.console') || pre.parentElement.classList.contains('prew')) return;
      const wrap = document.createElement('div');
      wrap.className = 'prew';
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'copybtn'; btn.textContent = 'Salin';
      btn.setAttribute('aria-label', 'Salin isi blok');
      btn.addEventListener('click', function () {
        const done = function (ok) {
          btn.textContent = ok ? 'Tersalin!' : 'Gagal';
          setTimeout(function () { btn.textContent = 'Salin'; }, 1400);
        };
        if (navigator.clipboard) navigator.clipboard.writeText(pre.textContent).then(function () { done(true); }, function () { done(false); });
        else done(false);
      });
      wrap.appendChild(btn);
    });
  }
  // Widget star GitHub: api.github.com mengizinkan CORS; cache 6 jam di localStorage
  // agar hemat kuota rate-limit anonim (60/jam/IP). Gagal diam-diam = tetap tampil '…' .
  function loadGhStats() {
    const el = $('gh-stars');
    if (!el) return;
    const repo = el.getAttribute('data-repo') || 'rizuku-v2/iki-api-id';
    function render(s, f) {
      el.textContent = fmt(s);
      const fe = $('gh-forks');
      if (fe) fe.textContent = fmt(f);
      const w = $('gh-widget');
      if (w) w.title = s + ' stars, ' + f + ' forks. Buka di GitHub';
    }
    try {
      const cached = JSON.parse(localStorage.getItem('iki-gh') || 'null');
      if (cached && cached.repo === repo && Date.now() - cached.at < 6 * 3600 * 1000) {
        render(cached.s, cached.f); return;
      }
    } catch (e) {}
    getJSON('https://api.github.com/repos/' + repo).then(function (j) {
      if (typeof j.stargazers_count !== 'number' || typeof j.forks_count !== 'number') return;
      const s = j.stargazers_count, f = j.forks_count;
      render(s, f);
      try { localStorage.setItem('iki-gh', JSON.stringify({ repo: repo, s: s, f: f, at: Date.now() })); } catch (e) {}
    }).catch(function () {});
  }
  window.Iki = { $, esc: esc, fmt: fmt, getJSON: getJSON, catalog: catalog, countUp: countUp };
  function boot() { markNav(); initCopy(); loadGhStats(); loadFreshness(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();