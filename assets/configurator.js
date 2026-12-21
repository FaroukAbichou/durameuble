// Le DuraMeuble — configurator. Runs entirely in the browser: catalogue (assets/catalog.json),
// cabinets rebuilt by the web builder (assets/builder.js) with the SketchUp builder's layout rules,
// 3D view (assets/viewer3d.js). Requests go out by WhatsApp with the project in the plugin's format.
(() => {
  const $ = s => document.querySelector(s);
  const el = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); e.innerHTML = html; return e; };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mm = v => Math.round(+v || 0);
  // everything runs in the browser: catalogue from assets/catalog.json, cabinets from the web builder
  const BASE = window.DM_BASE || '';
  let CATDATA = null;
  const api = async (path, body) => {
    if (path === '/api/catalog') {
      CATDATA = await (await fetch(BASE + '/assets/catalog.json?v=' + Date.now().toString(36).slice(0, -4))).json();
      return CATDATA;
    }
    if (path === '/api/preview') {
      const b = DMBuilder.build(body.type, body.params, CATDATA);
      return { type: body.type, params: body.params, w: b.w, h: b.h, d: b.d, kick: b.kick, fronts: b.fronts, shelves: b.shelves, dividers: b.dividers,
        handles: b.handles, build: b, hardware: DMBuilder.features(b, body.type, body.params, CATDATA), warnings: b.warnings };
    }
    if (path === '/api/estimate') return { available: false };
    if (path === '/api/request') {
      const c = body.client || {};
      if (!String(c.name || '').trim() || !String(c.phone || '').trim()) throw new Error('Nom et téléphone obligatoires');
      const d = new Date(), id = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${Math.random().toString(16).slice(2, 8)}`;
      const lines = (body.items || []).map(i => `• ${i.qty} × ${i.name} (${Math.round(i.params.width)}×${Math.round(i.params.height)}×${Math.round(i.params.depth)} mm)`);
      const code = btoa(unescape(encodeURIComponent(JSON.stringify((body.items || []).map(({ name, type, params, qty }) => ({ name, type, params, qty }))))));
      const text = `Bonjour Le DuraMeuble, demande de devis n° ${id}\n${c.name} — ${c.phone}${c.city ? ' — ' + c.city : ''}${c.email ? '\n' + c.email : ''}\n${lines.join('\n')}${c.message ? '\n' + c.message : ''}\n\nProjet (pour SketchUp) : ${code}`;
      return { id, whatsapp: `https://wa.me/${CATDATA.shop.whatsapp}?text=${encodeURIComponent(text)}` };
    }
    throw new Error('Inconnu');
  };

  // which settings to show (a setting that does nothing for the cabinet as it is set is hidden)
  function hiddenRule(p, get, pv) {
    const n = k => +get(k) || 0, has = k => get(k) !== undefined && get(k) !== null && get(k) !== '';
    switch (p.key) {
      case 'door_style': return n('doors') === 0;
      case 'drawers': return (has('below') && n('below') !== 0) || (S.type === 'base_sink' && n('lower') !== 1);
      case 'doors': return S.type === 'base_sink' && n('lower') === 1;
      case 'shelves_below': return n('below') === 0;
      case 'freezer_height': return n('fridge_doors') !== 2;
      case 'lower': return has('false_front') && n('false_front') === 0 && false;
      case 'shelves': return S.type === 'closet_drawers' && n('hanging') === 1;
      case 'handle_model': return !!pv && (pv.fronts || []).length === 0;
    }
    return false;
  }

  // labels of the plugin's 3D view, in French
  const FR = { 'Open': 'Ouvrir', 'Open the doors and drawers': 'Ouvrir les portes et tiroirs', 'X-ray': 'Transparence', 'See through the fronts': 'Voir à travers les façades',
    'Exploded': 'Éclaté', 'Pull the parts apart, numbered as on the production sheet': 'Écarter les pièces', 'Reset': 'Recentrer', 'Back to the starting view': 'Revenir à la vue de départ',
    'Drag to turn · scroll to zoom · right-drag to move': 'Glisser pour tourner · molette pour zoomer · clic droit pour déplacer' };

  const STEPS = ['Modèle', 'Dimensions', 'Aménagement', 'Finitions', 'Résumé'];
  const SECTION_OF_STEP = { 1: 'Dimensions', 2: 'Aménagement', 3: 'Finitions' };
  const FAM_CATS = { cuisine: ['Cuisine Durameuble', 'Base', 'Wall', 'Tall', 'Appliances'], dressing: ['Closet'] };
  const KEY = 'dm-projet-v1';

  let CAT = null, PV = null, step = 0, busy = 0, timer = null;
  const S = { family: new URLSearchParams(location.search).get('famille') === 'dressing' ? 'dressing' : 'cuisine', cat: null, preset: null, type: null, params: {}, name: '', qty: 1, editing: null };
  let project = []; try { project = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) {}
  const saveProject = () => { try { localStorage.setItem(KEY, JSON.stringify(project)); } catch (e) {} renderBar(); window.dmCount && window.dmCount(); };

  const typeDef = () => CAT.types.find(t => t.id === S.type);
  const get = k => { const p = typeDef() && typeDef().params.find(x => x.key === k); return S.params[k] ?? (p ? p.default : undefined); };
  const shown = p => !hiddenRule(p, get, PV);

  // ---------------------------------------------------------------- 3D colours (as in the plugin's panel)
  const colorOf = m => {
    if (m === 'metal') return 0xa7adb3;
    if (m === 'back') { const f = (CAT.finishes.back || [])[+get('back_mat') || 0]; const c = (f && f.color) || [238, 238, 234]; return (c[0] << 16) | (c[1] << 8) | c[2]; }
    const k = m === 'fronts' ? ['fronts', 'front_mat'] : ['carcass', 'carcass_mat'];
    const l = CAT.finishes[k[0]] || []; const fin = l[+get(k[1]) || 0] || l[0] || {};
    const c = fin.color || [220, 220, 220];
    return (c[0] << 16) | (c[1] << 8) | c[2];
  };
  const finishStyle = (list, i) => {
    const f = CAT.finishes[list][i]; if (!f) return '';
    const tx = f.texture && (CAT.textures || []).find(t => t.id === f.texture);
    return tx ? `background-image:url(${tx.src})` : `background:rgb(${(f.color || [220, 220, 220]).join(',')})`;
  };

  // ---------------------------------------------------------------- front elevation drawing for preset cards
  function elevation(pv) {
    if (!pv || !pv.w) return '';
    const w = pv.w, h = pv.h, k = pv.kick || 0, pad = 30, Y = z => h - z;
    let s = `<svg viewBox="${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}" preserveAspectRatio="xMidYMid meet">`;
    s += `<rect x="0" y="0" width="${w}" height="${h - k}" fill="#f4f3f1" stroke="#1f1f1f" stroke-width="${Math.max(w, h) / 160}"/>`;
    if (k) s += `<rect x="${w * 0.02}" y="${h - k}" width="${w * 0.96}" height="${k}" fill="#d9d6cf"/>`;
    (pv.shelves || []).forEach(z => { s += `<line x1="0" x2="${w}" y1="${Y(z)}" y2="${Y(z)}" stroke="#999" stroke-width="${Math.max(w, h) / 220}"/>`; });
    (pv.dividers || []).forEach(x => { s += `<line x1="${x}" x2="${x}" y1="0" y2="${h - k}" stroke="#999" stroke-width="${Math.max(w, h) / 220}"/>`; });
    (pv.fronts || []).forEach(f => { s += `<rect x="${f.x0}" y="${Y(f.z1)}" width="${f.x1 - f.x0}" height="${f.z1 - f.z0}" fill="#fff" stroke="#1f1f1f" stroke-width="${Math.max(w, h) / 240}"/>`; });
    (pv.handles || []).forEach(hd => {
      const L = hd.cc > 0 ? hd.cc + 24 : 26, t = Math.max(w, h) / 90;
      s += hd.dir === 'v' ? `<rect x="${hd.x - t / 2}" y="${Y(hd.z) - L / 2}" width="${t}" height="${L}" fill="#1f1f1f"/>` : `<rect x="${hd.x - L / 2}" y="${Y(hd.z) - t / 2}" width="${L}" height="${t}" fill="#1f1f1f"/>`;
    });
    return s + '</svg>';
  }

  // ---------------------------------------------------------------- preview (server)
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 220); }
  async function refresh() {
    if (!S.type) return;
    const my = ++busy; $('#cfgLoading').hidden = false;
    try {
      const pv = await api('/api/preview', { type: S.type, params: S.params });
      if (my !== busy) return;
      PV = pv;
      if (window.DMViewer && DMViewer.ok()) DMViewer.set(pv.build, colorOf);
      $('#cfgDims').textContent = `${mm(pv.w)} × ${mm(pv.h)} × ${mm(pv.d)} mm (L × H × P)`;
      const w = (pv.warnings || []).filter(Boolean);
      $('#cfgWarn').hidden = !w.length; $('#cfgWarn').textContent = w.join(' · ');
      if (step > 0 && step < 4) renderFieldsVisibility();
      if (step === 4) renderSummary();
    } catch (e) {
      $('#cfgWarn').hidden = false; $('#cfgWarn').textContent = e.message === 'Failed to fetch' ? 'Le serveur du configurateur ne répond pas.' : e.message;
    } finally { if (my === busy) $('#cfgLoading').hidden = true; }
  }

  // ---------------------------------------------------------------- steps
  function go(n) {
    if (n > 0 && !S.type) return;
    step = Math.max(0, Math.min(4, n));
    document.querySelectorAll('#cfgSteps li').forEach((li, i) => {
      li.classList.toggle('on', i === step); li.classList.toggle('done', i < step); li.classList.toggle('off', i > 0 && !S.type);
    });
    $('#cfgPrev').style.visibility = step === 0 ? 'hidden' : 'visible';
    $('#cfgNext').style.display = step === 4 ? 'none' : '';
    $('#cfgNext').disabled = !S.type;
    if (step === 0) renderModels(); else if (step === 4) renderSummary(); else renderFields(SECTION_OF_STEP[step]);
    $('#cfgBody').scrollTop = 0;
  }

  function renderModels() {
    const fams = CAT.families;
    const cats = FAM_CATS[S.family].filter(c => CAT.presets.some(p => p.cat === c));
    if (!S.cat || !cats.includes(S.cat)) S.cat = cats[0];
    const list = CAT.presets.filter(p => p.family === S.family && p.cat === S.cat);
    const b = $('#cfgBody'); b.innerHTML = '';
    b.append(el('h3', { class: 'cfg-h' }, 'Choisissez un modèle'), el('p', { class: 'cfg-sub' }, 'Partez d’un de nos modèles, vous réglerez ensuite les dimensions, l’intérieur et les finitions.'));
    const seg = el('div', { class: 'seg' }); fams.forEach(f => { const x = el('button', {}, esc(f.label)); x.classList.toggle('on', f.id === S.family); x.onclick = () => { S.family = f.id; S.cat = null; renderModels(); }; seg.append(x); });
    const chips = el('div', { class: 'chips' }); cats.forEach(c => { const x = el('button', {}, esc(c === 'Cuisine Durameuble' ? 'Modules DuraMeuble' : (CAT.cat_labels[c] || c))); x.classList.toggle('on', c === S.cat); x.onclick = () => { S.cat = c; renderModels(); }; chips.append(x); });
    const grid = el('div', { class: 'presets' });
    list.forEach(p => {
      const card = el('button', { class: 'preset' }, `${elevation(p.preview)}<div><div class="pn">${esc(p.name)}</div><div class="pd">${mm(p.params.width)} × ${mm(p.params.height)} × ${mm(p.params.depth)} mm</div></div>`);
      card.classList.toggle('on', S.preset === p.name);
      card.onclick = () => choosePreset(p);
      grid.append(card);
    });
    b.append(seg, chips, grid);
  }

  function choosePreset(p) {
    S.preset = p.name; S.type = p.type; S.params = { ...p.params }; S.name = p.name; S.qty = 1; S.editing = null; PV = null;
    $('#cfgName').textContent = p.name;
    refresh(); renderModels(); go(1);
  }

  function field(p) {
    const wrap = el('div', { class: 'fld', 'data-key': p.key });
    const v = get(p.key);
    const lab = el('label', {}, esc(p.label));
    wrap.append(lab);
    const set = val => { S.params[p.key] = val; schedule(); };
    if (p.kind === 'mm') {
      const min = p.min ?? 0, max = p.max ?? 3000;
      lab.innerHTML += `<em>${min}–${max} mm</em>`;
      const row = el('div', { class: 'mm' });
      const r = el('input', { type: 'range', min, max, step: 1, value: v });
      const n = el('div', { class: 'num' }, `<input type="number" min="${min}" max="${max}" step="1" value="${mm(v)}"><span>mm</span>`);
      const ni = n.querySelector('input');
      r.oninput = () => { ni.value = r.value; set(+r.value); };
      ni.onchange = () => { const x = Math.min(max, Math.max(min, +ni.value || min)); ni.value = x; r.value = x; set(x); };
      row.append(r, n); wrap.append(row);
    } else if (p.kind === 'int') {
      const st = el('div', { class: 'stepper' }, `<button type="button" aria-label="moins">−</button><output>${+v || 0}</output><button type="button" aria-label="plus">+</button>`);
      const [m, out, pl] = st.children;
      const upd = d => { const x = Math.max(0, Math.min(12, (+get(p.key) || 0) + d)); out.textContent = x; set(x); };
      m.onclick = () => upd(-1); pl.onclick = () => upd(1);
      wrap.append(st);
    } else if (p.kind === 'list' && (p.key === 'front_mat' || p.key === 'carcass_mat')) {
      const list = p.key === 'front_mat' ? 'fronts' : 'carcass';
      const sw = el('div', { class: 'sw' }), name = el('div', { class: 'sw-name' });
      (p.options || []).forEach(([l, val]) => {
        const b = el('button', { type: 'button', title: l, style: finishStyle(list, val), 'aria-label': l });
        b.classList.toggle('on', val === +v); if (val === +v) name.textContent = l;
        b.onclick = () => { sw.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); name.textContent = l; set(val); };
        sw.append(b);
      });
      wrap.append(sw, name);
    } else if (p.kind === 'list' && (p.options || []).length <= 4) {
      const o = el('div', { class: 'opts' });
      (p.options || []).forEach(([l, val]) => {
        const b = el('button', { type: 'button' }, esc(l)); b.classList.toggle('on', String(val) === String(v));
        b.onclick = () => { o.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); set(val); };
        o.append(b);
      });
      wrap.append(o);
    } else if (p.kind === 'list') {
      const s = el('select');
      (p.options || []).forEach(([l, val]) => { const op = el('option', { value: JSON.stringify(val) }, esc(l)); if (String(val) === String(v)) op.selected = true; s.append(op); });
      s.onchange = () => set(JSON.parse(s.value));
      wrap.append(s);
    } else return null;
    return wrap;
  }

  function renderFields(section) {
    const b = $('#cfgBody'); b.innerHTML = '';
    const intro = { Dimensions: 'Largeur, hauteur et profondeur du meuble, en millimètres.', 'Aménagement': 'Portes, tiroirs, étagères et séparations.', Finitions: 'Couleurs des façades et du caisson, poignées.' }[section];
    b.append(el('h3', { class: 'cfg-h' }, esc(section)), el('p', { class: 'cfg-sub' }, intro));
    const ps = typeDef().params.filter(p => p.section === section);
    let n = 0;
    ps.forEach(p => { const f = field(p); if (f) { b.append(f); n++; } });
    if (!n) b.append(el('p', { class: 'empty' }, 'Rien à régler ici pour ce modèle.'));
    renderFieldsVisibility();
  }
  function renderFieldsVisibility() {
    if (!typeDef()) return;
    document.querySelectorAll('#cfgBody .fld').forEach(f => { const p = typeDef().params.find(x => x.key === f.dataset.key); f.hidden = p ? !shown(p) : false; });
  }

  const labelOf = (p, v) => { const o = (p.options || []).find(([, val]) => String(val) === String(v)); return o ? o[0] : (p.kind === 'mm' ? `${mm(v)} mm` : v); };

  async function renderSummary() {
    const b = $('#cfgBody'); b.innerHTML = '';
    b.append(el('h3', { class: 'cfg-h' }, 'Résumé'), el('p', { class: 'cfg-sub' }, 'Vérifiez votre meuble, puis ajoutez-le à votre projet.'));
    const rows = el('div');
    const td = typeDef();
    rows.innerHTML = `<div class="sum-row"><span>Modèle</span><span>${esc(td.label)}</span></div>` +
      `<div class="sum-row"><span>Dimensions</span><span>${PV ? `${mm(PV.w)} × ${mm(PV.h)} × ${mm(PV.d)} mm` : ''}</span></div>` +
      td.params.filter(p => p.section !== 'Dimensions' && shown(p)).map(p => `<div class="sum-row"><span>${esc(p.label)}</span><span>${esc(labelOf(p, get(p.key)))}</span></div>`).join('');
    b.append(rows);
    if (PV && PV.hardware && PV.hardware.length) b.append(el('ul', { class: 'feat' }, PV.hardware.map(x => `<li>${esc(x)}</li>`).join('')));
    const est = el('div', { class: 'est' }, '<span class="l">Estimation</span><b>…</b>'); b.append(est);
    const add = el('div', { class: 'add-row' }, `<div class="field"><label>Nom du meuble</label><input id="itName" value="${esc(S.name)}"></div><div class="field"><label>Quantité</label><input id="itQty" type="number" min="1" max="50" value="${S.qty}"></div>`);
    b.append(add);
    const btn = el('button', { class: 'btn-primary full-btn' }, S.editing != null ? 'Mettre à jour dans mon projet' : 'Ajouter à mon projet');
    btn.onclick = addToProject; b.append(btn);
    const again = el('button', { class: 'btn-txt again' }, 'Choisir un autre modèle'); again.onclick = () => go(0); b.append(again);
    try {
      const e = await api('/api/estimate', { items: [{ type: S.type, params: S.params, qty: 1 }] });
      est.innerHTML = e.available ? `<span class="l">Estimation pour ce meuble</span><b>${e.from.toLocaleString('fr-FR')} – ${e.to.toLocaleString('fr-FR')} ${esc(e.currency)}</b><small>Fabrication et pose comprises. Prix confirmé après validation des mesures.</small>`
                                  : '<span class="l">Prix</span><b>Sur devis</b><small>Envoyez votre projet : nous vous rappelons avec le prix.</small>';
    } catch (e) { est.innerHTML = '<span class="l">Prix</span><b>Sur devis</b>'; }
  }

  function addToProject() {
    S.name = ($('#itName').value || S.name).trim(); S.qty = Math.max(1, +$('#itQty').value || 1);
    const it = { name: S.name, type: S.type, params: { ...S.params }, qty: S.qty, dims: PV ? [mm(PV.w), mm(PV.h), mm(PV.d)] : null, preview: PV ? { w: PV.w, h: PV.h, kick: PV.kick, fronts: PV.fronts, handles: PV.handles, shelves: PV.shelves, dividers: PV.dividers } : null };
    if (S.editing != null && project[S.editing]) project[S.editing] = it; else project.push(it);
    S.editing = null; saveProject(); openProject();
  }

  // ---------------------------------------------------------------- project
  async function renderBar() {
    const n = project.reduce((a, i) => a + (i.qty || 1), 0);
    $('#barCount').textContent = n; $('#openSend').disabled = !n; $('#projSend').disabled = !n;
    $('#barEst').textContent = '';
    if (!n) return;
    try {
      const e = await api('/api/estimate', { items: project });
      $('#barEst').textContent = e.available ? `· estimation ${e.from.toLocaleString('fr-FR')} – ${e.to.toLocaleString('fr-FR')} ${e.currency}` : '· prix sur devis';
    } catch (e) {}
  }
  function openProject() {
    const l = $('#projList'); l.innerHTML = '';
    if (!project.length) l.innerHTML = '<p class="empty">Votre projet est vide. Choisissez un modèle pour commencer.</p>';
    project.forEach((it, i) => {
      const r = el('div', { class: 'pitem' }, `<div><div class="pn">${esc(it.name)}</div><div class="pd">${it.dims ? it.dims.join(' × ') + ' mm' : ''}</div></div><div class="q">× ${it.qty}</div><div class="acts"><button data-e>Modifier</button><button data-d>Retirer</button></div>`);
      r.querySelector('[data-e]').onclick = () => { closeModals(); edit(i); };
      r.querySelector('[data-d]').onclick = () => { project.splice(i, 1); saveProject(); openProject(); };
      l.append(r);
    });
    $('#projEst').textContent = $('#barEst').textContent.replace(/^· /, 'Total : ');
    $('#projectModal').hidden = false;
  }
  function edit(i) {
    const it = project[i];
    S.type = it.type; S.params = { ...it.params }; S.name = it.name; S.qty = it.qty; S.editing = i; S.preset = null;
    const p = CAT.presets.find(x => x.type === it.type); if (p) { S.family = p.family; S.cat = p.cat; }
    $('#cfgName').textContent = it.name; refresh(); go(1);
  }
  const closeModals = () => document.querySelectorAll('.modal').forEach(m => { m.hidden = true; });
  function openSend() { closeModals(); $('#sendModal').hidden = false; }

  $('#sendForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = f.querySelector('.msg');
    const client = Object.fromEntries(new FormData(f).entries());
    msg.className = 'msg'; msg.textContent = 'Envoi…';
    try {
      const r = await api('/api/request', { kind: 'projet', client, items: project.map(({ name, type, params, qty }) => ({ name, type, params, qty })) });
      msg.innerHTML = `Votre demande n° <b>${esc(r.id)}</b> est prête. <a class="btn-txt" href="${esc(r.whatsapp)}" target="_blank" rel="noopener">Ouvrir WhatsApp et envoyer</a>`;
    } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
  });

  // ---------------------------------------------------------------- start
  document.querySelectorAll('#cfgSteps li').forEach((li, i) => li.onclick = () => go(i));
  $('#cfgPrev').onclick = () => go(step - 1);
  $('#cfgNext').onclick = () => go(step + 1);
  $('#openProject').onclick = openProject;
  $('#openSend').onclick = openSend; $('#projSend').onclick = openSend;
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModals);
  document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeModals(); }));

  (async () => {
    if (window.DMViewer) DMViewer.mount($('#v3'));
    try { CAT = await api('/api/catalog'); }
    catch (e) { $('#cfgBody').innerHTML = '<p class="empty">Le configurateur ne répond pas pour le moment. Écrivez-nous sur WhatsApp : 24 777 792.</p>'; return; }
    renderBar(); go(0);
    const want = new URLSearchParams(location.search).get('modele');
    const asked = want && CAT.presets.find(p => p.name === want);
    if (asked) { S.family = asked.family; S.cat = asked.cat; choosePreset(asked); }
    else {
      const first = CAT.presets.find(p => p.family === S.family);
      if (first) { S.preset = first.name; S.type = first.type; S.params = { ...first.params }; S.name = first.name; $('#cfgName').textContent = first.name; refresh(); go(0); }
    }
    if (location.hash === '#projet') openProject();
  })();
})();
