// Le DuraMeuble — configurator, static version (GitHub Pages): the plugin's modules as a catalogue,
// a project kept in this browser, sent by WhatsApp. Same project format as the 3D configurator
// ({ name, type, params, qty, dims } in localStorage "dm-projet-v1"), so nothing is lost when it comes back.
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'dm-projet-v1';
  const BASE = window.DM_BASE || '';
  const FAMS = [['cuisine', 'Cuisine'], ['dressing', 'Dressing']];
  const ORDER = { cuisine: ['Cuisine Durameuble', 'Base', 'Wall', 'Tall', 'Appliances'], dressing: ['Closet'] };

  let DATA = null;
  let fam = new URLSearchParams(location.search).get('famille') === 'dressing' ? 'dressing' : 'cuisine';
  let project = []; try { project = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(project)); } catch (e) {} bar(); window.dmCount && window.dmCount(); };
  const dims = m => `${m.dims[0]} × ${m.dims[1]} × ${m.dims[2]} mm`;

  function add(m) {
    const it = project.find(i => i.name === m.name && i.type === m.type);
    if (it) it.qty += 1; else project.push({ name: m.name, type: m.type, params: m.params, qty: 1, dims: m.dims });
    save(); render();
  }
  const qtyOf = m => (project.find(i => i.name === m.name && i.type === m.type) || {}).qty || 0;

  function render() {
    $('#famTabs').innerHTML = FAMS.map(([id, l]) => `<button data-f="${id}" class="${id === fam ? 'on' : ''}" style="font-size:22px">${l}</button>`).join('');
    const cats = ORDER[fam].filter(c => DATA.modules.some(m => m.cat === c));
    $('#catIndex').innerHTML = cats.map(c => `<li><a href="#c-${c.replace(/\W/g, '')}">${esc(DATA.cats[c] || c)}</a></li>`).join('');
    $('#catBlocks').innerHTML = cats.map(c => {
      const mods = DATA.modules.filter(m => m.cat === c && m.family === fam);
      return `<div class="family" id="c-${c.replace(/\W/g, '')}"><h3 class="t-xlarge">${esc(DATA.cats[c] || c)}</h3><p>Cliquez sur un module pour l’ajouter à votre projet.</p><div class="mods">` +
        mods.map(m => { const q = qtyOf(m); return `<button class="mod" data-m="${esc(m.name)}" style="background:none;border:0;padding:0;cursor:pointer;text-align:left;font:inherit">${m.svg}<span><span class="n">${esc(m.name)}</span><br><span class="d">${dims(m)}</span><br><span class="btn-txt" style="font-size:13px;margin-top:6px">${q ? `Dans mon projet × ${q}` : 'Ajouter'}</span></span></button>`; }).join('') +
        '</div></div>';
    }).join('');
    spy();
  }

  // sticky index (same behaviour as site.js, for blocks drawn here)
  function spy() {
    const links = [...document.querySelectorAll('#catIndex a')];
    const cur = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean).filter(t => t.getBoundingClientRect().top < innerHeight * 0.4).pop();
    links.forEach((a, i) => a.classList.toggle('active', cur ? a.getAttribute('href') === '#' + cur.id : i === 0));
  }
  addEventListener('scroll', spy, { passive: true });

  function bar() {
    const n = project.reduce((a, i) => a + (i.qty || 1), 0);
    $('#barCount').textContent = n; $('#openSend').disabled = !n; $('#projSend').disabled = !n;
  }

  function openProject() {
    const l = $('#projList');
    l.innerHTML = project.length ? '' : '<p class="empty">Votre projet est vide. Cliquez sur un module pour l’ajouter.</p>';
    project.forEach((it, i) => {
      const r = document.createElement('div'); r.className = 'pitem';
      r.innerHTML = `<div><div class="pn">${esc(it.name)}</div><div class="pd">${it.dims ? esc(it.dims.join(' × ')) + ' mm' : ''}</div></div>
        <div class="stepper"><button type="button" data-q="-1" aria-label="moins">−</button><output>${it.qty}</output><button type="button" data-q="1" aria-label="plus">+</button></div>
        <div class="acts"><button data-d>Retirer</button></div>`;
      r.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { it.qty = Math.max(1, it.qty + +b.dataset.q); save(); openProject(); render(); });
      r.querySelector('[data-d]').onclick = () => { project.splice(i, 1); save(); openProject(); render(); };
      l.append(r);
    });
    $('#projectModal').hidden = false;
  }
  const closeModals = () => document.querySelectorAll('.modal').forEach(m => { m.hidden = true; });

  $('#sendForm').addEventListener('submit', e => {
    e.preventDefault();
    const c = Object.fromEntries(new FormData(e.target).entries());
    const lines = project.map(i => `• ${i.qty} × ${i.name}${i.dims ? ` (${i.dims.join('×')} mm)` : ''}`);
    const text = `Bonjour Le DuraMeuble, voici mon projet :\n${lines.join('\n')}\n\n${c.name} — ${c.phone}${c.city ? ' — ' + c.city : ''}${c.email ? '\n' + c.email : ''}${c.message ? '\n' + c.message : ''}`;
    const url = `https://wa.me/${DATA.whatsapp}?text=${encodeURIComponent(text)}`;
    e.target.querySelector('.msg').innerHTML = `Votre message est prêt. <a class="btn-txt" href="${url}" target="_blank" rel="noopener">Ouvrir WhatsApp et envoyer</a>`;
  });

  document.addEventListener('click', e => {
    const f = e.target.closest('#famTabs button'); if (f) { fam = f.dataset.f; render(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const m = e.target.closest('[data-m]'); if (m) { add(DATA.modules.find(x => x.name === m.dataset.m)); }
  });
  $('#openProject').onclick = openProject;
  $('#openSend').onclick = $('#projSend').onclick = () => { closeModals(); $('#sendModal').hidden = false; };
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModals);
  document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeModals(); }));

  fetch(BASE + '/assets/modules.json').then(r => r.json()).then(d => {
    DATA = d;
    const want = new URLSearchParams(location.search).get('modele');
    const asked = want && d.modules.find(m => m.name === want);
    if (asked) fam = asked.family;
    render(); bar();
    if (asked) { add(asked); const el = document.querySelector(`[data-m="${CSS.escape(asked.name)}"]`); el && el.scrollIntoView({ block: 'center' }); }
    if (location.hash === '#projet') openProject();
  }).catch(() => { $('#catBlocks').innerHTML = '<p class="empty">Les modules n’ont pas pu être chargés. Écrivez-nous sur WhatsApp : 24 777 792.</p>'; });
})();
