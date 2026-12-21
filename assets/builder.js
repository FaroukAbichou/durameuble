// Le DuraMeuble — web cabinet builder.
// Rebuilds a cabinet in the browser from its type and settings, with the layout rules of the shop's
// SketchUp builder (same types, same settings, same thicknesses, gaps, plinth, shelves, doors,
// drawers…), without the workshop detail (drilling, CNC, assembly fittings). The settings it takes
// are the plugin's own, so the shop rebuilds the exact cabinet in SketchUp from a web project.
//
// Axes as in SketchUp: x = width (left → right), y = depth (0 = front, + towards the back),
// z = height (0 = floor). Millimetres.
//
//   DMBuilder.build(type, params, catalog) -> { w, h, d, kick, parts, moves, fronts, shelves,
//                                               dividers, handles, rods, legs, extras, warnings }
(() => {
  const MIN_SHELF_GAP = 72, MIN_DOOR_HEIGHT = 150;

  function build(type, params, CAT) {
    const C = CAT.cfg, HW = CAT.hw || {};
    const p = Object.assign({}, CAT.defaults[type] || {}, params || {});
    const num = (k, d = 0) => { const v = p[k]; return v === undefined || v === null || v === '' ? d : +v; };
    const int = (k, d = 0) => Math.round(num(k, d));
    const t = +C.thickness, g = +(p.gap ?? C.front_gap);
    const w = num('width'), h = num('height'), d = num('depth');
    const out = { w, h, d, kick: 0, parts: [], moves: {}, fronts: [], shelves: [], dividers: [], handles: [], rods: [], legs: [], extras: [], warnings: [] };
    const warn = s => out.warnings.push(s);
    let K = 0, inner = d, sections = [[t, w - t]], grpN = 0, golaDone = false;
    const wall = type.startsWith('upper');
    const panel = (role, mat, box, grp) => { const pt = { role, mat, box: box.map(Number), grp: grp || null }; out.parts.push(pt); return pt; };
    const newGrp = kind => `${kind}${++grpN}`;

    // ---------------------------------------------------------------- handles
    const model = () => {
      let id = String(p.handle_model ?? '');
      if (!id && String(p.handle) === '4') id = 'gola';
      return id ? (C.handle_models || []).find(m => m.id === id) || null : null;
    };
    const HT = { push: 0, bar: 1, knob: 2, profile: 3, gola: 4 };
    const handleType = () => { const m = model(); return m ? (HT[m.type] ?? 1) : int('handle'); };
    const gola = () => { const m = model(); return !!(m && m.type === 'gola' && type.startsWith('base')); };

    // ---------------------------------------------------------------- fronts
    const overlay = () => (int('frame') === 1 || type === 'base_corner' ? 0 : int('overlay'));
    const inset = () => overlay() === 2;
    const frontY = () => (inset() ? 0 : int('frame') === 1 ? -2 * t : -t);

    function frontPanel(role, x0, z0, x1, z1, grp) {
      if (overlay() > 0) {
        const sideIn = inset() ? t : t / 2;
        if (Math.abs(x0 - g / 2) < 0.01) x0 += sideIn;
        if (Math.abs(x1 - (w - g / 2)) < 0.01) x1 -= sideIn;
        if (inset()) { const zb = K + t; if (z0 < zb + g / 2) z0 = zb + g / 2; if (z1 > h - t - g / 2) z1 = h - t - g / 2; }
      }
      const m = model();
      if (m && !/Dishwasher|Appliance/.test(role)) {
        if (m.type === 'profile') { if (wall) z0 += +m.profile_h || 20; else z1 -= +m.profile_h || 20; }
        else if (m.type === 'gola' && gola() && z1 >= h - g - 0.5) z1 -= +m.gola_drop || 30;
      }
      const fy = frontY();
      const pt = panel(role, 'fronts', [x0, fy, z0, x1, fy + t, z1], grp);
      out.fronts.push({ role, x0, z0, x1, z1 });
      return pt;
    }

    function handle(fp, kind, side) {
      const [x0, , z0, x1, , z1] = fp.box;
      const ht = handleType(), m = model(), hc = C.handles;
      if (ht === 0 || ht === 5) return;
      if (ht === 3) { out.handles.push({ type: 3, dir: 'h', x: (x0 + x1) / 2, z: wall ? z0 : z1, len: x1 - x0, grp: fp.grp }); return; }
      if (ht === 4) { if (!golaDone && gola()) { golaDone = true; out.handles.push({ type: 4, dir: 'h', x: w / 2, z: h, len: w, grp: null }); } return; }
      const cc = ht === 1 ? (m ? +m.cc : num('handle_cc', 160)) : 0;
      const len = ht === 1 ? (m && m.length ? +m.length : cc + 32) : (m && m.length ? +m.length : 30);
      const e = +hc.edge_distance, fh = z1 - z0;
      if (kind === 'door') {
        const x = side === 'left' ? x1 - e : x0 + e;
        const lo = z0 + +hc.end_distance + cc / 2, hi = z1 - +hc.end_distance - cc / 2;
        if (hi < lo) return;
        const zc = wall ? lo : fh <= 1000 ? hi : Math.min(Math.max(+hc.tall_height, lo), Math.max(lo, hi));
        out.handles.push({ type: ht, dir: 'v', x, z: zc, cc, len, grp: fp.grp });
      } else {
        if (cc > (x1 - x0) - 80) return;
        const zc = kind === 'flap' ? z0 + e : kind === 'top' ? z1 - e : fh <= +hc.drawer_center_below ? (z0 + z1) / 2 : z1 - e - 20;
        out.handles.push({ type: ht, dir: 'h', x: (x0 + x1) / 2, z: zc, cc, len, grp: fp.grp });
      }
    }

    function door(role, x0, z0, x1, z1, side, appliance) {
      if (z1 - z0 < MIN_DOOR_HEIGHT) { warn(`${role} : ${Math.round(z1 - z0)} mm de haut, trop court pour une porte (laissé ouvert)`); return null; }
      const grp = newGrp('door');
      const dp = frontPanel(role, x0, z0, x1, z1, grp);
      const px = side === 'left' ? dp.box[0] : dp.box[3];
      out.moves[grp] = { kind: 'rot', axis: [0, 0, 1], pivot: [px, frontY(), dp.box[2]], angle: side === 'left' ? -95 : 95 };
      if (!appliance) handle(dp, 'door', side);
      else handle(dp, 'door', side);
      return dp;
    }

    function doors(count, z0, z1, x0 = 0, x1 = w, label = 'Porte') {
      if (count <= 0) return;
      if (count === 1) door(label, x0 + g / 2, z0 + g / 2, x1 - g / 2, z1 - g / 2, HW.hinge_side === 'right' ? 'right' : 'left');
      else {
        const mid = (x0 + x1) / 2;
        door(label, x0 + g / 2, z0 + g / 2, mid - g / 2, z1 - g / 2, 'left');
        door(label, mid + g / 2, z0 + g / 2, x1 - g / 2, z1 - g / 2, 'right');
      }
    }

    function flap(x0, z0, x1, z1) {
      const grp = newGrp('flap');
      const fp = frontPanel('Abattant', x0, z0, x1, z1, grp);
      out.moves[grp] = { kind: 'rot', axis: [1, 0, 0], pivot: [0, frontY(), fp.box[5]], angle: -100 };
      handle(fp, 'flap');
      return fp;
    }

    // ---------------------------------------------------------------- carcass
    function carcass({ kick = true, top = 'rails', back = true } = {}) {
      const k = kick ? num('toe_kick', 100) : 0; K = k; out.kick = k;
      if (int('back', C.back_panel.default) === 0) back = false;
      const hdf = back && int('back', C.back_panel.default) === 2;
      if (top === 'rails' && int('top_style') === 1 && !gola()) top = 'full';
      panel('Côté gauche', 'carcass', [0, 0, k, t, d, h]);
      panel('Côté droit', 'carcass', [w - t, 0, k, w, d, h]);
      const bd = back && !hdf ? d - t : d;
      panel('Fond', 'carcass', [t, 0, k, w - t, bd, k + t]);
      if (back && !hdf) panel('Dos', 'carcass', [t, d - t, k, w - t, d, h]);
      let tops = 0;
      if (top === 'rails') {
        const r = +C.rail_depth;
        panel('Traverse avant', 'carcass', [t, 0, h - t, w - t, r, h]);
        panel('Traverse arrière', 'carcass', [t, bd - r, h - t, w - t, bd, h]);
        tops = 2;
      } else if (top === 'full') { panel('Dessus', 'carcass', [t, 0, h - t, w - t, bd, h]); tops = 1; }
      inner = bd;
      if (hdf) {
        const tb = +((CAT.finishes.back || [])[int('back_mat')] || {}).thickness || 5;
        const gd = +C.back_panel.groove_depth;
        const y1 = d - num('back_setback', +C.back_panel.groove_setback), y0 = y1 - tb;
        panel('Dos', 'back', [t - gd + 1, y0, k + t - gd + 1, w - t + gd - 1, y1, tops ? h - t + gd - 1 : h - 1]);
        inner = y0;
      }
      if (kick && k > 0) {
        if (int('plinth') === 1) {
          const lg = C.legs, xs = [+lg.inset, w - lg.inset];
          if (w > lg.middle_from) xs.splice(1, 0, w / 2);
          [+lg.inset, bd - lg.inset].forEach(y => xs.forEach(x => out.legs.push({ x, y, h: k })));
        } else if (int('plinth') !== 2) {
          const s = +C.toe_kick_setback;
          panel('Plinthe', 'carcass', [0, s, 0, w, s + t, k]);
        }
      }
      sections = [[t, w - t]];
    }

    function dividers(n, zb, zt) {
      if (n <= 0) return;
      const sw = (w - 2 * t - n * t) / (n + 1);
      if (sw < 100) { warn('Trop de séparations pour cette largeur'); return; }
      const secs = []; let xs = t;
      for (let i = 0; i < n; i++) {
        const x0 = t + (i + 1) * sw + i * t;
        panel('Séparation', 'carcass', [x0, 0, zb, x0 + t, inner, zt]);
        out.dividers.push(x0 + t / 2);
        secs.push([xs, x0]); xs = x0 + t;
      }
      secs.push([xs, w - t]);
      sections = secs;
    }

    function fixedShelf(z, role = 'Tablette fixe') {
      out.shelves.push(z);
      return panel(role, 'carcass', [t, 0, z - t, w - t, inner, z]);
    }

    const shelfY = () => {
      const full = p.shelf_depth !== undefined && int('shelf_depth') === 0;
      let fy = full ? 0 : num('shelf_front', +C.shelf_front_setback);
      const bg = full ? 0 : num('shelf_back', 2);
      if (inset()) fy = Math.max(fy, t + 2);
      return [fy, inner - bg];
    };

    function placeShelves(bottoms, role) {
      const [fy, by] = shelfY();
      sections.forEach(([x0, x1]) => bottoms.forEach(z => panel(role, 'carcass', [x0, fy, z, x1, by, z + t])));
      bottoms.forEach(z => out.shelves.push(z + t));
    }

    function shelves(zb, zt, count, role = 'Étagère') {
      if (count <= 0) return;
      const fit = Math.floor((zt - zb - MIN_SHELF_GAP) / (t + MIN_SHELF_GAP));
      if (count > fit) { warn(`Seulement ${Math.max(fit, 0)} étagère(s) tiennent dans ${Math.round(zt - zb)} mm (${count} demandées)`); count = fit; if (count <= 0) return; }
      const pitch = +C.shelf_pin_pitch || 32, gap = (zt - zb - count * t) / (count + 1);
      const list = [];
      for (let i = 0; i < count; i++) { const target = zb + (i + 1) * gap + i * t; const hz = zb + Math.round((target - 4 - zb) / pitch) * pitch; list.push(hz + 4); }
      placeShelves(list, role);
    }

    function mmList(key) { return String(p[key] ?? '').replace(/;/g, ',').split(/[,\s]+/).map(v => parseFloat(v.replace(',', '.'))).filter(v => v > 0); }
    function stackedShelves(bottomSp, topSp, zb, zt) {
      const low = []; let z = zb;
      bottomSp.forEach(sp => { z += sp; low.push(z); z += t; });
      let high = [], z2 = zt;
      topSp.forEach(sp => { z2 -= sp; high.push(z2 - t); z2 -= t; });
      if (z > z2 + 0.01) { warn(`Les étagères du bas et du haut se chevauchent (${Math.round(z - z2)} mm de trop) : celles du haut sont retirées`); high = []; z2 = zt; }
      const keep = low.filter(b => b + t <= zt - 1);
      if (keep.length < low.length) warn(`${low.length - keep.length} étagère(s) du bas ne tiennent pas dans la hauteur`);
      placeShelves(keep.concat(high), 'Étagère');
      return [z, z2];
    }

    function rod(z) { out.rods.push({ z, y: inner / 2, x0: t, x1: w - t }); }

    // ---------------------------------------------------------------- drawers
    function drawerHeights(count, total) {
      let given = String(p.drawer_heights ?? '').split(/[,;\s]+/).map(Number).filter(v => v > 0).slice(0, count);
      const rest = count - given.length, left = total - given.reduce((a, b) => a + b, 0);
      if (!rest && given.length) given[given.length - 1] += left;
      let list = given.concat(Array(rest).fill(rest > 0 ? left / rest : 0));
      if (list.some(x => x < 80)) { warn('Hauteurs de tiroirs impossibles : tiroirs égaux'); list = Array(count).fill(total / count); }
      return list.reverse(); // bottom -> top
    }

    function drawers(count, z0, z1) {
      if (count <= 0) return;
      const dc = C.drawers;
      const room = inner - dc.depth_allowance - (inset() ? t : 0);
      const rc = C.runner || {};
      const nl = Math.max(...(rc.lengths || dc.runner_lengths).filter(l => l <= room), -Infinity);
      if (!isFinite(nl)) { warn('Meuble trop peu profond pour les coulisses de tiroir'); return; }
      const minF = rc.mount === 'metal' && rc.box
        ? Math.min(...rc.box.heights.map(([, sh, bh]) => Math.max(+sh, +rc.box.panel_t + +bh))) + +dc.box_lift + g
        : 60 + +dc.box_lift + +dc.box_top_gap + g;
      const fit = Math.floor((z1 - z0) / minF);
      if (fit < count) {
        if (fit <= 0) { warn(`Pas de place pour un tiroir : ${Math.round(z1 - z0)} mm`); return; }
        warn(`Seulement ${fit} tiroir(s) tiennent dans ${Math.round(z1 - z0)} mm (${count} demandés)`); count = fit;
      }
      const hs = drawerHeights(count, z1 - z0 - count * g);
      let fz = z0 + g / 2;
      const bx0 = t + 13, bx1 = w - t - 13, by0 = +dc.box_front_setback + (inset() ? t : 0), by1 = by0 + nl - dc.box_shorter_than_runner;
      for (let i = 0; i < count; i++) {
        if (i > 0) fz += hs[i - 1] + g;
        const fh = hs[i], grp = newGrp('drawer');
        const fp = frontPanel('Façade tiroir', g / 2, fz, w - g / 2, fz + fh, grp);
        out.moves[grp] = { kind: 'slide', vec: [0, -Math.round(nl * 0.8), 0] };
        const zb = fz + +dc.box_lift, sideH = Math.max(60, Math.min(fh - +dc.box_top_gap - +dc.box_lift, 200));
        panel('Côté tiroir', 'drawer', [bx0, by0, zb, bx0 + 16, by1, zb + sideH], grp);
        panel('Côté tiroir', 'drawer', [bx1 - 16, by0, zb, bx1, by1, zb + sideH], grp);
        panel('Fond tiroir', 'carcass', [bx0 + 16, by0, zb, bx1 - 16, by1, zb + 16], grp);
        panel('Dos tiroir', 'carcass', [bx0 + 16, by1 - 16, zb + 16, bx1 - 16, by1, zb + Math.max(60, sideH - 20)], grp);
        handle(fp, 'drawer');
      }
      out.extras.push({ kind: 'runners', count, nl });
    }

    // ---------------------------------------------------------------- types (as the SketchUp builder)
    switch (type) {
      case 'base_doors':
        carcass(); dividers(int('dividers'), K + t, h - t); shelves(K + t, h - t, int('shelves')); doors(int('doors'), K, h); break;
      case 'base_drawers':
        carcass(); drawers(int('drawers'), K, h); break;
      case 'base_drawer_doors': {
        carcass();
        const split = int('drawers') > 0 ? h - int('drawers') * num('drawer_height') : h;
        if (split < h) fixedShelf(split, 'Traverse tiroir');
        shelves(K + t, split - t, int('shelves')); drawers(int('drawers'), split, h); doors(int('doors'), K, split); break;
      }
      case 'base_sink': {
        carcass();
        const split = num('false_front') > 1 ? h - num('false_front') : h;
        if (split < h) frontPanel('Bandeau', g / 2, split + g / 2, w - g / 2, h - g / 2);
        if (int('lower') === 1) drawers(Math.max(int('drawers', 1), 1), K, split); else doors(int('doors'), K, split);
        break;
      }
      case 'base_blind': case 'upper_blind': {
        const up = type === 'upper_blind';
        carcass({ kick: !up, top: up ? 'full' : 'rails' });
        shelves((up ? 0 : K) + t, h - t, int('shelves'));
        const bw = num('blind_width'), left = int('blind_side') === 0, z0 = up ? 0 : K;
        const [bx0, bx1] = left ? [0, bw] : [w - bw, w];
        frontPanel('Panneau fixe', bx0 + g / 2, z0 + g / 2, bx1 - g / 2, h - g / 2);
        const [dx0, dx1] = left ? [bw, w] : [0, w - bw];
        door('Porte', dx0 + g / 2, z0 + g / 2, dx1 - g / 2, h - g / 2, left ? 'right' : 'left');
        break;
      }
      case 'base_oven': {
        carcass(); const split = h - num('niche_height'); fixedShelf(split, 'Tablette four'); drawers(int('drawers'), K, split);
        out.extras.push({ kind: 'appliance', name: 'Four', box: [t, 0, split, w - t, inner, h - t] });
        break;
      }
      case 'upper_doors':
        carcass({ kick: false, top: 'full' }); dividers(int('dividers'), t, h - t); shelves(t, h - t, int('shelves')); doors(int('doors'), 0, h); break;
      case 'upper_flap':
        carcass({ kick: false, top: 'full' }); shelves(t, h - t, int('shelves'));
        if (HW.lift === 'hf' || HW.lift === 'bifold') { const zm = Math.round(h / 2); flap(g / 2, g / 2, w - g / 2, zm - g / 2); flap(g / 2, zm + g / 2, w - g / 2, h - g / 2); }
        else flap(g / 2, g / 2, w - g / 2, h - g / 2);
        break;
      case 'upper_niche': {
        carcass({ kick: false, top: 'full' }); const nz = num('niche_height'); fixedShelf(nz, 'Tablette niche'); shelves(nz, h - t, int('shelves')); doors(int('doors'), nz, h); break;
      }
      case 'tall_pantry': {
        carcass({ top: 'full' }); const sp = num('split');
        if (sp <= K + t + 50 || sp >= h - t - 50) { shelves(K + t, h - t, int('shelves_lower') + int('shelves_upper')); doors(int('doors'), K, h); }
        else {
          fixedShelf(sp); shelves(K + t, sp - t, int('shelves_lower')); shelves(sp, h - t, int('shelves_upper'));
          doors(int('doors'), K, sp, 0, w, 'Porte basse'); doors(int('doors'), sp, h, 0, w, 'Porte haute');
        }
        break;
      }
      case 'tall_appliance': {
        carcass({ top: 'full' }); const nb = num('niche_bottom'), nt = num('niche_top');
        if (nb > K + t + 1) fixedShelf(nb, 'Bas de niche');
        fixedShelf(nt + t, 'Haut de niche');
        if (nb > K + 100) {
          if (int('below') === 2) shelves(K + t, nb, int('shelves_below'));
          else if (int('below') === 1) { shelves(K + t, nb, int('shelves_below')); doors(1, K, nb, 0, w, 'Porte basse'); }
          else drawers(int('drawers'), K, nb);
        }
        shelves(nt + t, h - t, int('shelves')); doors(int('doors'), nt, h);
        out.extras.push({ kind: 'appliance', name: 'Appareil', box: [t, 0, nb, w - t, inner, nt] });
        break;
      }
      case 'tall_larder': {
        carcass({ top: 'full' });
        const grp = newGrp('larder');
        const fp = frontPanel('Façade coulissante', g / 2, K + g / 2, w - g / 2, h - g / 2, grp);
        out.moves[grp] = { kind: 'slide', vec: [0, -Math.round(inner * 0.85), 0] };
        handle(fp, 'door', 'left');
        const n = Math.max(int('baskets', 5), 1), bx0 = t + 15, bx1 = w - t - 15, by0 = 20, by1 = inner - 40, zb = K + t + 60, zt = h - t - 120;
        const step = n > 1 ? (zt - zb) / (n - 1) : 0;
        for (let i = 0; i < n; i++) { const z = zb + i * step; panel('Panier', 'metal', [bx0, by0, z, bx1, by1, z + 8], grp); panel('Panier', 'metal', [bx0, by0, z, bx1, by0 + 4, z + 90], grp); }
        if (w < 280 || w > 620) warn('Les coulissants de colonne demandent en général 300 à 600 mm de largeur');
        break;
      }
      case 'base_dishwasher': {
        K = num('toe_kick', 100); out.kick = K;
        const grp = newGrp('appliance');
        const fp = frontPanel('Façade lave-vaisselle', g / 2, K + g / 2, w - g / 2, h - g / 2, grp);
        out.moves[grp] = { kind: 'rot', axis: [1, 0, 0], pivot: [0, frontY(), fp.box[2]], angle: 80 };
        handle(fp, 'top');
        if (K > 0 && int('plinth') === 0) { const s = +C.toe_kick_setback; panel('Plinthe', 'carcass', [0, s, 0, w, s + t, K]); }
        out.extras.push({ kind: 'appliance', name: 'Lave-vaisselle', box: [g, 0, K, w - g, d - 20, h - 20] });
        break;
      }
      case 'tall_fridge': {
        carcass({ top: 'full' });
        const nz = K + t + num('niche_height');
        fixedShelf(nz + t, 'Haut de niche'); shelves(nz + t, h - t, int('shelves')); doors(int('doors'), nz, h, 0, w, 'Porte haute');
        if (int('fridge_doors') === 2) {
          const fz = K + num('freezer_height');
          door('Porte réfrigérateur', g / 2, K + g / 2, w - g / 2, fz - g / 2, 'left', true);
          door('Porte réfrigérateur', g / 2, fz + g / 2, w - g / 2, nz - g / 2, 'left', true);
        } else if (int('fridge_doors') !== 0) door('Porte réfrigérateur', g / 2, K + g / 2, w - g / 2, nz - g / 2, 'left', true);
        out.extras.push({ kind: 'appliance', name: 'Réfrigérateur', box: [t + 2, 0, K + t, w - t - 2, inner - 5, nz] });
        break;
      }
      case 'tall_oven_micro': {
        carcass({ top: 'full' });
        const ob = num('oven_bottom'), oh = num('oven_height'), mh = num('micro_height');
        fixedShelf(ob, 'Tablette four'); const mb = ob + oh + t; fixedShelf(mb, 'Tablette micro-ondes'); const mt = mb + mh + t; fixedShelf(mt, 'Haut de niche');
        if (ob > K + 150) drawers(int('drawers'), K, ob - t);
        shelves(mt, h - t, int('shelves')); doors(int('doors'), mt - t, h);
        out.extras.push({ kind: 'appliance', name: 'Four', box: [t, 0, ob, w - t, inner, mb - t] });
        out.extras.push({ kind: 'appliance', name: 'Micro-ondes', box: [t, 0, mb, w - t, inner, mt - t] });
        break;
      }
      case 'closet_shelves':
        carcass({ top: 'full' }); dividers(int('dividers'), K + t, h - t); shelves(K + t, h - t, int('shelves')); doors(int('doors'), K, h); break;
      case 'closet_hanging': {
        carcass({ top: 'full' }); const hs = num('shelf_height'); fixedShelf(hs + t, 'Tablette chapelière'); rod(hs - 70); shelves(hs + t, h - t, int('shelves')); doors(int('doors'), K, h); break;
      }
      case 'closet_custom': {
        carcass({ top: 'full' });
        const [g0, g1] = stackedShelves(mmList('bottom_spaces'), mmList('top_spaces'), K + t, h - t);
        if (int('rod') === 1) { if (g1 - g0 >= 300) rod(g1 - num('rod_drop', 70)); else warn(`Pas de place pour une tringle au milieu (${Math.round(g1 - g0)} mm)`); }
        doors(int('doors'), K, h); break;
      }
      case 'closet_double': {
        carcass({ top: 'full' }); const u = num('shelf_height'), mm = num('middle_height');
        fixedShelf(u + t, 'Tablette haute'); rod(u - 70); fixedShelf(mm + t, 'Tablette milieu'); rod(mm - 70); doors(int('doors'), K, h); break;
      }
      case 'closet_drawers': {
        carcass({ top: 'full' }); const dz = num('drawer_zone'); fixedShelf(dz + t); drawers(int('drawers'), K, dz);
        if (int('hanging') === 1) { const hs = num('shelf_height'); fixedShelf(hs + t, 'Tablette chapelière'); rod(hs - 70); } else shelves(dz + t, h - t, int('shelves'));
        doors(int('doors'), dz, h); break;
      }
      case 'wine_rack': {
        carcass({ kick: num('toe_kick', 0) > 0, top: 'full' });
        const cols = Math.max(int('columns', 3), 1), rows = Math.max(int('rows', 4), 1);
        dividers(cols - 1, K + t, h - t);
        const ch = (h - t - (K + t) - (rows - 1) * t) / rows;
        if (ch < 90) warn('Cases à bouteilles de moins de 90 mm');
        sections.forEach(([x0, x1]) => { for (let i = 1; i < rows; i++) { const z = K + t + i * ch + (i - 1) * t; panel('Étagère casier', 'carcass', [x0, 0, z, x1, inner, z + t]); out.shelves.push(z + t); } });
        break;
      }
      case 'base_corner': {
        const b = num('width_b'); K = num('toe_kick', 100); out.kick = K;
        const yb = d - b, xi = w - d;
        if (b < d + 200 || w < d + 200) { warn('Les deux côtés de l’angle doivent faire au moins profondeur + 200 mm'); break; }
        panel('Côté gauche', 'carcass', [0, 0, K, t, d, h]);
        panel('Côté B', 'carcass', [xi, yb, K, w, yb + t, h]);
        panel('Dos A', 'carcass', [t, d - t, K, w, d, h]);
        panel('Dos B', 'carcass', [w - t, yb + t, K, w, d - t, h]);
        [[K, 'Fond'], [h - t, 'Dessus']].forEach(([z, nm]) => { panel(nm, 'carcass', [t, 0, z, w - t, d - t, z + t]); panel(nm, 'carcass', [xi, yb + t, z, w - t, 0, z + t]); });
        const s = +C.toe_kick_setback;
        if (K > 0 && int('plinth') === 0) { panel('Plinthe', 'carcass', [0, s, 0, xi + s + t, s + t, K]); panel('Plinthe', 'carcass', [xi + s, yb, 0, xi + s + t, s, K]); }
        else if (K > 0 && int('plinth') === 1) { const i2 = +C.legs.inset; [[i2, i2], [i2, d - i2], [xi + i2, yb + i2], [w - i2, yb + i2], [w - i2, d - i2], [xi + i2, i2]].forEach(([x, y]) => out.legs.push({ x, y, h: K })); }
        const n = int('shelves'), pitch = +C.shelf_pin_pitch || 32;
        for (let i = 0; i < n; i++) {
          let z = K + t + (i + 1) * (h - K - 2 * t) / (n + 1);
          z = K + t + Math.round((z - K - t) / pitch) * pitch + 4;
          panel('Étagère', 'carcass', [t + 1, 20, z, xi - 1, d - t - 2, z + t]); panel('Étagère', 'carcass', [xi + 20, yb + t + 1, z, w - t - 1, d - t - 2, z + t]); out.shelves.push(z + t);
        }
        const yEnd = -g / 2, y0 = yb + g / 2;
        if (int('corner_doors') === 1) {
          // two doors meeting in the corner
          door('Porte A', g / 2, K + g / 2, xi - t - g / 2, h - g / 2, 'left');
          const grp = newGrp('door');
          panel('Porte B', 'fronts', [xi - t, y0, K + g / 2, xi, yEnd, h - g / 2], grp);
          out.fronts.push({ role: 'Porte B', x0: w + (y0 - yb) - d, z0: K + g / 2, x1: w + (yEnd - yb) - d, z1: h - g / 2 });
          out.moves[grp] = { kind: 'rot', axis: [0, 0, 1], pivot: [xi - t, y0, K], angle: 95 };
        } else {
          // Blum bi-fold: leaf B rides on leaf A
          const a = door('Porte pliante A', g / 2, K + g / 2, xi - t - g / 2, h - g / 2, 'left');
          if (a) {
            panel('Porte pliante B', 'fronts', [xi - t, y0, K + g / 2, xi, yEnd, h - g / 2], a.grp);
            out.fronts.push({ role: 'Porte pliante B', x0: xi + 10, z0: K + g / 2, x1: xi + 10 + (yEnd - y0), z1: h - g / 2 });
            out.moves[a.grp].angle = -90;
          }
        }
        out.d = d; out.w = w;
        break;
      }
      default:
        warn('Ce modèle n’est pas encore disponible en ligne');
    }

    // face frame (frame = 1)
    if (int('frame') === 1 && !['base_corner', 'base_dishwasher', 'wine_rack'].includes(type)) {
      const sw = 38;
      panel('Montant', 'fronts', [0, -t, K, sw, 0, h]); panel('Montant', 'fronts', [w - sw, -t, K, w, 0, h]);
      panel('Traverse', 'fronts', [sw, -t, h - sw, w - sw, 0, h]); panel('Traverse', 'fronts', [sw, -t, K, w - sw, 0, K + sw]);
    }
    return out;
  }

  // what the client is told is in the cabinet (no workshop detail)
  function features(b, type, params, CAT) {
    const f = [];
    const doorsN = b.fronts.filter(x => /Porte/.test(x.role)).length, drawersN = b.fronts.filter(x => /tiroir/.test(x.role)).length;
    if (doorsN) f.push(`${doorsN} porte(s), charnières Blum à fermeture amortie`);
    if (drawersN) f.push(`${drawersN} tiroir(s) Blum, coulisses à sortie totale et fermeture amortie`);
    if (b.fronts.some(x => /Abattant/.test(x.role))) f.push('Abattant avec relevage Blum AVENTOS');
    if (b.rods.length) f.push(`${b.rods.length} tringle(s) de penderie`);
    const sh = b.parts.filter(x => /Étagère/.test(x.role)).length; if (sh) f.push(`${sh} étagère(s)`);
    if (b.legs.length) f.push(`${b.legs.length} pieds réglables`);
    const m = (CAT.cfg.handle_models || []).find(x => x.id === String(params.handle_model ?? (CAT.defaults[type] || {}).handle_model ?? ''));
    if (m) f.push(m.name);
    return f;
  }

  window.DMBuilder = { build, features };
})();
