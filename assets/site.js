// Le DuraMeuble — shared page behaviour
(() => {
  const header = document.getElementById('header');
  const hero = document.getElementById('hero');
  if (header && hero) {
    const onScroll = () => header.classList.toggle('solid', window.scrollY > hero.offsetHeight - 80);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // burger menu
  const drawer = document.getElementById('drawer');
  document.querySelectorAll('[data-menu]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); drawer && drawer.classList.toggle('open'); }));

  // number of furniture in "Mon projet" (heart icon), from the configurator
  const count = () => { try { return JSON.parse(localStorage.getItem('dm-projet-v1') || '[]').reduce((a, i) => a + (i.qty || 1), 0); } catch (e) { return 0; } };
  window.dmCount = () => document.querySelectorAll('[data-count]').forEach(c => { const n = count(); c.hidden = !n; c.innerHTML = `<b>${n}</b>`; });
  window.dmCount();

  // fade-up reveal
  const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));

  // sticky index: the block in view is the active entry (as on euromobil.com)
  const idx = document.querySelector('.index');
  if (idx) {
    const links = [...idx.querySelectorAll('a[href^="#"]')];
    const targets = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
    const spy = () => {
      let cur = targets[0];
      targets.forEach(t => { if (t.getBoundingClientRect().top < window.innerHeight * 0.4) cur = t; });
      links.forEach(a => a.classList.toggle('active', cur && a.getAttribute('href') === '#' + cur.id));
    };
    window.addEventListener('scroll', spy, { passive: true }); spy();
  }

  // list filters (Réalisations)
  document.querySelectorAll('.filters').forEach(f => f.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    f.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    const v = b.dataset.f;
    document.querySelectorAll('.list .post').forEach(p => { p.hidden = v !== 'all' && p.dataset.cat !== v; });
  }));

  // request forms (doors, contact): saved on the server, then offered in WhatsApp
  document.querySelectorAll('form[data-request]').forEach(form => form.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = form.querySelector('.msg');
    const fd = Object.fromEntries(new FormData(form).entries());
    const client = { name: fd.name, phone: fd.phone, city: fd.city, email: fd.email, message: fd.message };
    const kind = form.dataset.request;
    const body = { kind, client, items: [] };
    if (kind === 'porte') body.door = { 'Type': fd.door_type, 'Largeur': fd.width + ' mm', 'Hauteur': fd.height + ' mm', 'Finition': fd.finish, 'Ouverture': fd.opening, 'Quantité': fd.qty };
    msg.className = 'msg';
    if (window.DM_STATIC) {
      // no server (GitHub Pages): the request goes out as a WhatsApp message
      const lines = body.door ? Object.entries(body.door).map(([k, v]) => `${k} : ${v}`) : [];
      form.querySelectorAll('[data-k]').forEach(el => { if (el.value) lines.push(`${el.dataset.k} : ${el.value}`); });
      const pj = form.querySelector('[data-projet]');
      if (pj && pj.checked) {
        try {
          const items = JSON.parse(localStorage.getItem('dm-projet-v1') || '[]');
          if (items.length) {
            lines.push(`Mon projet (${items.length} module${items.length > 1 ? 's' : ''}) :`);
            items.forEach(it => lines.push(`- ${it.qty > 1 ? it.qty + ' × ' : ''}${it.name || it.label || it.type || 'Module'}${it.dims ? ` ${it.dims.join(' × ')} mm` : ''}`));
          }
        } catch (_) {}
      }
      const title = { porte: 'demande de devis porte', rdv: 'demande de rendez-vous de conception' }[kind] || 'je vous contacte pour un projet';
      const text = `Bonjour Le DuraMeuble, ${title} :\n${lines.join('\n')}${lines.length ? '\n' : ''}\n${client.name} — ${client.phone}${client.city ? ' — ' + client.city : ''}${client.email ? '\n' + client.email : ''}${client.message ? '\n' + client.message : ''}`;
      msg.innerHTML = `Votre message est prêt. <a class="btn-txt" href="https://wa.me/21624777792?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Ouvrir WhatsApp et envoyer</a>`;
      return;
    }
    msg.textContent = 'Envoi…';
    try {
      const r = await fetch('/api/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Erreur');
      msg.innerHTML = `Merci ! Votre demande n° <b>${j.id}</b> est enregistrée. <a class="btn-txt" href="${j.whatsapp}" target="_blank" rel="noopener">Envoyer aussi sur WhatsApp</a>`;
      form.reset();
    } catch (err) {
      msg.className = 'msg err';
      msg.textContent = err.message === 'Failed to fetch' ? 'Le serveur ne répond pas. Écrivez-nous sur WhatsApp : 24 777 792.' : err.message;
    }
  }));
})();
