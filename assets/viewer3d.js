// Le DuraMeuble — 3D view of a cabinet from the web builder (assets/builder.js), with three.js.
// SketchUp axes (x width, y depth towards the back, z up, mm) are drawn as three.js (x, z, -y).
//   DMViewer.mount(el); DMViewer.set(build, colorOf)   colorOf(mat) -> 0xRRGGBB
(() => {
  let el, renderer, scene, camera, controls, root, groups = {}, moves = {}, fitBox = null;
  let open = 0, openT = 0, xray = false, expl = 0, explT = 0, ok = true, partMeshes = [];
  const V = (x, y, z) => new THREE.Vector3(x, z, -y);
  const LABELS = [['open', 'Ouvrir'], ['xray', 'Transparence'], ['explode', 'Éclaté'], ['fit', 'Recentrer']];

  function mount(host) {
    el = document.createElement('div'); el.className = 'v3d';
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch (e) { ok = false; el.innerHTML = '<p style="padding:40px">La vue 3D n’est pas disponible sur cet appareil.</p>'; host.append(el); return; }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    el.append(renderer.domElement);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(28, 1, 10, 60000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xa8a196, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 0.45); sun.position.set(0.6, 1.2, 1.0); scene.add(sun);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.14; controls.screenSpacePanning = true;
    el.insertAdjacentHTML('beforeend', `<div class="v3bar">${LABELS.map(([k, l]) => `<button type="button" data-v3="${k}">${l}</button>`).join('')}</div><div class="v3tip">Glisser pour tourner · molette pour zoomer · clic droit pour déplacer</div>`);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-v3]'); if (!b) return;
      const k = b.dataset.v3;
      if (k === 'open') { openT = openT ? 0 : 1; b.classList.toggle('on', !!openT); }
      if (k === 'xray') { xray = !xray; b.classList.toggle('on', xray); applyXray(); }
      if (k === 'explode') { explT = explT ? 0 : 1; b.classList.toggle('on', !!explT); }
      if (k === 'fit') fit();
    });
    host.append(el);
    new ResizeObserver(resize).observe(host);
    resize(); loop();
  }

  function resize() {
    if (!ok || !el) return;
    const w = el.clientWidth || 600, h = el.clientHeight || 400;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  const box = (b, mat) => {
    const [x0, y0, z0, x1, y1, z1] = b;
    const g = new THREE.BoxGeometry(Math.max(x1 - x0, 0.5), Math.max(z1 - z0, 0.5), Math.max(y1 - y0, 0.5));
    const m = new THREE.Mesh(g, mat);
    m.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x3a3834, transparent: true, opacity: 0.45 }));
    m.add(e);
    return m;
  };

  function set(b, colorOf) {
    if (!ok || !scene) return;
    if (root) scene.remove(root);
    root = new THREE.Group(); groups = {}; moves = b.moves || {}; partMeshes = [];
    const mats = {};
    const matOf = kind => mats[kind] || (mats[kind] = new THREE.MeshLambertMaterial({ color: colorOf(kind), transparent: true, opacity: 1 }));
    const grpOf = id => {
      if (!id) return root;
      if (!groups[id]) {
        const mv = moves[id] || {};
        const pivot = new THREE.Group();
        if (mv.kind === 'rot') { pivot.position.copy(V(...mv.pivot)); }
        pivot.userData = { mv, base: pivot.position.clone() };
        const inner = new THREE.Group();
        if (mv.kind === 'rot') inner.position.copy(V(...mv.pivot).multiplyScalar(-1));
        pivot.add(inner); root.add(pivot); groups[id] = { pivot, inner };
      }
      return groups[id].inner;
    };
    const cx = b.w / 2, cz = b.h / 2, cy = b.d / 2;
    b.parts.forEach(pt => {
      const m = box(pt.box, matOf(pt.mat === 'drawer' ? 'metal' : pt.mat));
      const c = V((pt.box[0] + pt.box[3]) / 2 - cx, (pt.box[1] + pt.box[4]) / 2 - cy, (pt.box[2] + pt.box[5]) / 2 - cz);
      m.userData = { home: m.position.clone(), dir: c.lengthSq() ? c.normalize() : new THREE.Vector3(), front: pt.mat === 'fronts' };
      partMeshes.push(m);
      grpOf(pt.grp).add(m);
    });
    const dark = new THREE.MeshLambertMaterial({ color: 0x2b2b2b }), metal = new THREE.MeshLambertMaterial({ color: 0xa7adb3 });
    (b.handles || []).forEach(hd => {
      const fy = -18 - 14, L = hd.type === 2 ? 14 : (hd.len || 160);
      let bb;
      if (hd.type === 4) bb = [0, -6, b.h - 40, b.w, 0, b.h - 10];
      else if (hd.type === 3) bb = [hd.x - hd.len / 2, -22, hd.z - 12, hd.x + hd.len / 2, -16, hd.z + 12];
      else if (hd.type === 2) bb = [hd.x - 12, fy, hd.z - 12, hd.x + 12, -18, hd.z + 12];
      else bb = hd.dir === 'v' ? [hd.x - 6, fy, hd.z - L / 2, hd.x + 6, -18, hd.z + L / 2] : [hd.x - L / 2, fy, hd.z - 6, hd.x + L / 2, -18, hd.z + 6];
      grpOf(hd.grp).add(box(bb, dark));
    });
    (b.rods || []).forEach(r => {
      const g = new THREE.CylinderGeometry(12, 12, r.x1 - r.x0, 20);
      const m = new THREE.Mesh(g, metal); m.rotation.z = Math.PI / 2; m.position.copy(V((r.x0 + r.x1) / 2, r.y, r.z)); root.add(m);
    });
    (b.legs || []).forEach(l => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, l.h, 16), dark); m.position.copy(V(l.x, l.y, l.h / 2)); root.add(m);
    });
    (b.extras || []).filter(x => x.kind === 'appliance').forEach(a => {
      const m = box(a.box, new THREE.MeshLambertMaterial({ color: 0x8c8c8c, transparent: true, opacity: 0.35 }));
      root.add(m);
    });
    scene.add(root);
    const bb = new THREE.Box3().setFromObject(root);
    const sz = bb.getSize(new THREE.Vector3()), old = fitBox && fitBox.getSize(new THREE.Vector3());
    const changed = !old || Math.abs(sz.x - old.x) > old.x * 0.15 || Math.abs(sz.y - old.y) > old.y * 0.15 || Math.abs(sz.z - old.z) > old.z * 0.15;
    fitBox = bb;
    if (changed) fit(); else controls.target.copy(bb.getCenter(new THREE.Vector3()));
    applyXray();
  }

  function fit() {
    if (!fitBox) return;
    const c = fitBox.getCenter(new THREE.Vector3()), s = fitBox.getSize(new THREE.Vector3());
    const r = s.length() / 2;
    const fov = THREE.MathUtils.degToRad(camera.fov), dist = r / Math.sin(Math.min(fov, fov * camera.aspect) / 2) * 1.05;
    const dir = new THREE.Vector3(0.45, 0.32, 1).normalize();
    camera.position.copy(c.clone().addScaledVector(dir, dist));
    controls.target.copy(c); controls.update();
  }

  function applyXray() {
    partMeshes.forEach(m => { if (m.userData.front) { m.material = m.material.clone(); m.material.opacity = xray ? 0.18 : 1; m.material.depthWrite = !xray; } });
  }

  function loop() {
    requestAnimationFrame(loop);
    if (!ok) return;
    open += (openT - open) * 0.12; expl += (explT - expl) * 0.12;
    Object.values(groups).forEach(({ pivot }) => {
      const mv = pivot.userData.mv || {};
      if (mv.kind === 'rot') {
        const a = THREE.MathUtils.degToRad(mv.angle || 0) * open;
        const ax = mv.axis || [0, 0, 1];
        pivot.rotation.set(0, 0, 0);
        if (ax[2]) pivot.rotation.y = a; else if (ax[0]) pivot.rotation.x = -a;
      } else if (mv.kind === 'slide') {
        pivot.position.copy(V(...mv.vec).multiplyScalar(open));
      }
    });
    partMeshes.forEach(m => { m.position.copy(m.userData.home).addScaledVector(m.userData.dir, expl * 160); });
    controls.update();
    renderer.render(scene, camera);
  }

  window.DMViewer = { mount, set, ok: () => ok };
})();
