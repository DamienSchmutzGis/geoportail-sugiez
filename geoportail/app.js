/* Géoportail Villa Sugiez — carte LV95, couches perso, outil de coupe */
(() => {
'use strict';

// ---------- Projection LV95 / grille WMTS swisstopo (étendue sous 10 cm) ----------
const RES = [4000,3750,3500,3250,3000,2750,2500,2250,2000,1750,1500,1250,1000,750,650,500,
  250,100,50,20,10,5,2.5,2,1.5,1,0.5,0.25,0.1,0.05,0.025,0.0125,0.00625];
const crs = new L.Proj.CRS('EPSG:2056',
  '+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +k_0=1 +x_0=2600000 +y_0=1200000 +ellps=bessel +towgs84=674.374,15.056,405.346,0,0,0,0 +units=m +no_defs',
  { resolutions: RES, origin: [2420000, 1350000],
    bounds: L.bounds([2420000, 1030000], [2900000, 1350000]) });
const toLL = (x, y) => crs.unproject(L.point(x, y));
const toXY = ll => { const p = crs.project(ll); return [p.x, p.y]; };

const map = L.map('map', { crs, maxZoom: 32, minZoom: 14, zoomSnap: 1,
  attributionControl: true, doubleClickZoom: true });
map.attributionControl.setPrefix(false);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

const wmts = (layer, fmt, maxN) => L.tileLayer(
  `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/2056/{z}/{x}/{y}.${fmt}`,
  { maxNativeZoom: maxN, maxZoom: 32, attribution: '© swisstopo' });
const fonds = {
  carte: wmts('ch.swisstopo.pixelkarte-farbe', 'jpeg', 27),
  swissimage: wmts('ch.swisstopo.swissimage', 'jpeg', 28),
  aucun: null,
};
const cadastre = wmts('ch.kantone.cadastralwebmap-farbe', 'png', 28);
cadastre.options.attribution = '© Cantons';
let fondActif = fonds.carte; fondActif.addTo(map);
document.querySelectorAll('input[name=fond]').forEach(r => r.addEventListener('change', e => {
  if (fondActif) map.removeLayer(fondActif);
  fondActif = fonds[e.target.value]; if (fondActif) fondActif.addTo(map).bringToBack();
}));
document.getElementById('cadastre').addEventListener('change', e =>
  e.target.checked ? cadastre.addTo(map).setZIndex(50) : map.removeLayer(cadastre));

const own = (dir, maxN, op) => L.tileLayer(`data/${dir}/{z}/{x}/{y}.webp`,
  { minNativeZoom: 21, maxNativeZoom: maxN, maxZoom: 32, opacity: op, zIndex: 20,
    errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });
const ortho = own('ortho', 32, 1).addTo(map);
const mns = own('mns', 30, 0.8);
mns.options.zIndex = 30;
const bind = (chk, rng, lyr) => {
  document.getElementById(chk).addEventListener('change', e => e.target.checked ? lyr.addTo(map) : map.removeLayer(lyr));
  document.getElementById(rng).addEventListener('input', e => lyr.setOpacity(e.target.value / 100));
};
bind('lyrOrtho', 'opOrtho', ortho); bind('lyrMns', 'opMns', mns);

// ---------- Métadonnées LiDAR ----------
const geo = window.geo = { meta: null, cut: null, dsm: null };
fetch('data/lidar.json').then(r => r.json()).then(meta => {
  geo.meta = meta;
  const [x0, y0, x1, y1] = meta.bounds;
  const bb = L.latLngBounds(toLL(x0 - 2, y0 - 2), toLL(x1 + 2, y1 + 2));
  ortho.options.bounds = mns.options.bounds = bb; ortho.redraw(); mns.redraw();
  map.fitBounds(L.latLngBounds(toLL(x0, y0), toLL(x1, y1)), { padding: [20, 20] });
  document.getElementById('legLo').textContent = meta.mns.legend[0].toFixed(1) + ' m';
  document.getElementById('legHi').textContent = meta.mns.legend[1].toFixed(1) + ' m';
  geo.tileSet = new Set(meta.pts.tiles.map(t => t[0] + '_' + t[1]));
  fetch('data/' + meta.mns.file).then(r => r.arrayBuffer()).then(b => geo.dsm = new Uint16Array(b));
});

const fmt = (v, d = 2) => v.toLocaleString('fr-CH', { minimumFractionDigits: d, maximumFractionDigits: d });
const zAt = (x, y) => {
  const m = geo.meta; if (!m || !geo.dsm) return null;
  const c = Math.floor((x - m.mns.left) / m.mns.cell), r = Math.floor((m.mns.top - y) / m.mns.cell);
  if (c < 0 || r < 0 || c >= m.mns.width || r >= m.mns.height) return null;
  const v = geo.dsm[r * m.mns.width + c]; return v ? m.zmin + (v - 1) / 1000 : null;
};
map.on('mousemove', e => {
  const [x, y] = toXY(e.latlng);
  document.getElementById('coords').textContent = `E ${fmt(x)} · N ${fmt(y)}`;
  const z = zAt(x, y);
  document.getElementById('alti').textContent = z == null ? 'Z —' : `Z ${fmt(z)} m`;
});

// ---------- Tracé de l'axe de coupe ----------
let drawing = false, verts = [], axisLayer = L.layerGroup().addTo(map), tmpLine = null;
const btnCut = document.getElementById('btnCut'), btnClear = document.getElementById('btnClear');
const widthInput = document.getElementById('width');
const getWidth = () => Math.min(5, Math.max(0.02, parseFloat(widthInput.value) || 0.2));

function startDraw() {
  clearCut(); drawing = true; verts = [];
  btnCut.textContent = 'Terminer'; btnCut.classList.add('active');
  map.getContainer().classList.add('drawing'); map.doubleClickZoom.disable();
}
function endDraw() {
  drawing = false; btnCut.textContent = 'Tracer une coupe'; btnCut.classList.remove('active');
  map.getContainer().classList.remove('drawing');
  setTimeout(() => map.doubleClickZoom.enable(), 300);
  if (tmpLine) { map.removeLayer(tmpLine); tmpLine = null; }
  if (verts.length >= 2) computeCut(); else clearCut();
}
function clearCut() {
  axisLayer.clearLayers(); verts = []; geo.cut = null; profile = null;
  document.getElementById('profile').classList.add('hidden');
  document.getElementById('cutInfo').textContent = ''; btnClear.disabled = true;
  map.invalidateSize(); window.dispatchEvent(new Event('cutchange'));
}
btnCut.onclick = () => drawing ? endDraw() : startDraw();
btnClear.onclick = clearCut;
widthInput.addEventListener('change', () => { if (geo.cut) computeCut(); });

function addVertex(xy) {
  const last = verts[verts.length - 1];
  if (last) {
    const pxA = map.latLngToContainerPoint(toLL(...last)), pxB = map.latLngToContainerPoint(toLL(...xy));
    if (pxA.distanceTo(pxB) < 6) return;
  }
  verts.push(xy); redrawAxis();
}
map.on('click', e => { if (drawing) addVertex(toXY(e.latlng)); });
map.on('dblclick', e => { if (drawing) { L.DomEvent.stop(e); endDraw(); } });
map.on('mousemove', e => {
  if (!drawing || !verts.length) return;
  const ll = [...verts.map(v => toLL(...v)), e.latlng];
  if (tmpLine) tmpLine.setLatLngs(ll);
  else tmpLine = L.polyline(ll, { color: '#c2410c', dashArray: '4 6', weight: 2, interactive: false }).addTo(map);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && drawing) { verts = []; endDraw(); }
  if (e.key === 'Enter' && drawing) endDraw();
});

function corridor(pts, w) {           // polygone du couloir (décalage ±w/2 par segment, jonctions moyennées)
  const h = w / 2, L1 = [], L2 = [];
  for (let i = 0; i < pts.length; i++) {
    const nrm = [];
    if (i > 0) nrm.push(segN(pts[i - 1], pts[i]));
    if (i < pts.length - 1) nrm.push(segN(pts[i], pts[i + 1]));
    let nx = nrm.reduce((s, n) => s + n[0], 0), ny = nrm.reduce((s, n) => s + n[1], 0);
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const cos = nrm.length === 2 ? Math.max(0.3, nx * nrm[0][0] + ny * nrm[0][1]) : 1;
    L1.push([pts[i][0] + nx * h / cos, pts[i][1] + ny * h / cos]);
    L2.push([pts[i][0] - nx * h / cos, pts[i][1] - ny * h / cos]);
  }
  return L1.concat(L2.reverse());
}
function segN(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }

function redrawAxis() {
  axisLayer.clearLayers();
  if (!verts.length) return;
  if (verts.length >= 2) {
    L.polygon(corridor(verts, getWidth()).map(v => toLL(...v)),
      { color: '#c2410c', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(axisLayer);
    L.polyline(verts.map(v => toLL(...v)), { color: '#c2410c', weight: 2.5, interactive: false }).addTo(axisLayer);
  }
  verts.forEach((v, i) => {
    const lab = i === 0 ? 'A' : (i === verts.length - 1 && !drawing ? 'B' : '');
    const mk = L.circleMarker(toLL(...v), { radius: lab ? 6 : 4, color: '#c2410c', fillColor: '#fff', fillOpacity: 1, weight: 2 });
    if (lab) mk.bindTooltip(lab, { permanent: true, direction: 'top', className: 'lbl', offset: [0, -6] });
    mk.addTo(axisLayer);
  });
}

// ---------- Extraction des points ----------
const tileCache = new Map();
function loadTile(key) {
  if (!tileCache.has(key)) tileCache.set(key, fetch(`data/pts/${key}.bin`).then(r => r.arrayBuffer()).then(buf => {
    const n = buf.byteLength / 9, [c, r] = key.split('_').map(Number), m = geo.meta.pts;
    return { n, xyz: new Uint16Array(buf, 0, n * 3), rgb: new Uint8Array(buf, n * 6, n * 3),
             ox: m.x0 + c * m.size, oy: m.y0 + r * m.size };
  }));
  return tileCache.get(key);
}

let profile = null;
async function computeCut() {
  const w = getWidth(), h = w / 2, pts = verts.slice();
  geo.cut = { pts, width: w }; redrawAxis(); btnClear.disabled = false;
  window.dispatchEvent(new Event('cutchange'));
  const info = document.getElementById('cutInfo');
  info.textContent = 'Chargement des points…';
  const m = geo.meta.pts;
  // segments
  const segs = []; let cum = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) continue;
    segs.push({ ax, ay, ux: (bx - ax) / len, uy: (by - ay) / len, len, cum,
      minx: Math.min(ax, bx) - h, maxx: Math.max(ax, bx) + h, miny: Math.min(ay, by) - h, maxy: Math.max(ay, by) + h });
    cum += len;
  }
  const keys = new Set();
  for (const s of segs) {
    for (let c = Math.floor((s.minx - m.x0) / m.size); c <= Math.floor((s.maxx - m.x0) / m.size); c++)
      for (let r = Math.floor((s.miny - m.y0) / m.size); r <= Math.floor((s.maxy - m.y0) / m.size); r++)
        if (geo.tileSet.has(c + '_' + r)) keys.add(c + '_' + r);
  }
  const tiles = await Promise.all([...keys].map(loadTile));
  if (geo.cut?.pts !== pts) return;   // un autre tracé a été lancé entre-temps
  const D = [], Z = [], O = [], X = [], Y = [], C = [], zmin = geo.meta.zmin;
  for (const t of tiles) {
    const { n, xyz, rgb, ox, oy } = t;
    for (const s of segs) {
      if (ox > s.maxx || ox + m.size < s.minx || oy > s.maxy || oy + m.size < s.miny) continue;
      for (let i = 0; i < n; i++) {
        const x = ox + xyz[3 * i] / 1000, y = oy + xyz[3 * i + 1] / 1000;
        if (x < s.minx || x > s.maxx || y < s.miny || y > s.maxy) continue;
        const dx = x - s.ax, dy = y - s.ay, tt = dx * s.ux + dy * s.uy;
        if (tt < 0 || tt > s.len) continue;
        const off = -dx * s.uy + dy * s.ux;
        if (off < -h || off > h) continue;
        D.push(s.cum + tt); Z.push(zmin + xyz[3 * i + 2] / 1000); O.push(off); X.push(x); Y.push(y);
        C.push(rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]);
      }
    }
  }
  profile = { d: Float64Array.from(D), z: Float64Array.from(Z), off: Float32Array.from(O),
    x: Float64Array.from(X), y: Float64Array.from(Y), rgb: Uint8Array.from(C), length: cum, width: w, axis: pts, segs };
  profile.n = profile.d.length;
  let zl = Infinity, zh = -Infinity; for (const v of profile.z) { if (v < zl) zl = v; if (v > zh) zh = v; }
  profile.zl = zl; profile.zh = zh;
  info.innerHTML = `Longueur ${fmt(cum)} m · couloir ${fmt(w)} m<br>${profile.n.toLocaleString('fr-CH')} points extraits`;
  document.getElementById('profStats').textContent = profile.n
    ? `L = ${fmt(cum)} m · Z ${fmt(zl)} – ${fmt(zh)} m · ${profile.n.toLocaleString('fr-CH')} pts` : 'aucun point dans le couloir';
  document.getElementById('profile').classList.remove('hidden');
  map.invalidateSize();
  resetView(); drawProfile();
}

// position XY le long de l'axe
function along(d) {
  for (const s of profile.segs) if (d <= s.cum + s.len + 1e-9)
    return [s.ax + s.ux * (d - s.cum), s.ay + s.uy * (d - s.cum)];
  const s = profile.segs[profile.segs.length - 1]; return [s.ax + s.ux * s.len, s.ay + s.uy * s.len];
}

// ---------- Ligne d'enveloppe ----------
function envelope(mode) {
  if (mode === 'none' || !profile?.n) return [];
  const bin = Math.max(0.01, profile.length / 3000), nb = Math.ceil(profile.length / bin) + 1;
  const v = new Float64Array(nb).fill(mode === 'max' ? -Infinity : Infinity);
  for (let i = 0; i < profile.n; i++) {
    const b = Math.floor(profile.d[i] / bin), z = profile.z[i];
    if (mode === 'max' ? z > v[b] : z < v[b]) v[b] = z;
  }
  const lines = []; let cur = [];
  for (let b = 0; b < nb; b++) {
    if (isFinite(v[b])) cur.push([(b + 0.5) * bin, v[b]]);
    else if (cur.length) { if (cur.length > 1) lines.push(cur); cur = []; }
  }
  if (cur.length > 1) lines.push(cur);
  // pas de trou si le vide fait < 3 bins : on raccorde
  const out = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (prev && l[0][0] - prev[prev.length - 1][0] < bin * 4) prev.push(...l); else out.push(l);
  }
  return out;
}

// ---------- Rendu du profil ----------
const cv = document.getElementById('profCanvas'), cursorEl = document.getElementById('profCursor');
const ui = { color: document.getElementById('colorMode'), scale: document.getElementById('scaleMode'), env: document.getElementById('envMode') };
let view = null;   // {cd, cz, kx, ky}
const PAD = { l: 64, r: 18, t: 16, b: 36 };

function resetView(W, H) {
  if (!profile?.n) { view = null; return; }
  W = W || cv.clientWidth; H = H || cv.clientHeight;
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const dr = Math.max(profile.length, 0.5), zr = Math.max(profile.zh - profile.zl, 0.5);
  const sm = ui.scale.value;
  let kx, ky;
  if (sm === 'fit') { kx = pw / (dr * 1.02); ky = ph / (zr * 1.1); }
  else { const ve = +sm; kx = Math.min(pw / (dr * 1.02), ph / (zr * 1.1 * ve)); ky = kx * ve; }
  view = { cd: profile.length / 2, cz: (profile.zl + profile.zh) / 2, kx, ky };
}
function niceStep(range, target) {
  const raw = range / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
function layout(W, H, v) {
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const sx = d => PAD.l + pw / 2 + (d - v.cd) * v.kx, sy = z => PAD.t + ph / 2 - (z - v.cz) * v.ky;
  const d0 = v.cd - pw / 2 / v.kx, d1 = v.cd + pw / 2 / v.kx, z0 = v.cz - ph / 2 / v.ky, z1 = v.cz + ph / 2 / v.ky;
  return { pw, ph, sx, sy, d0, d1, z0, z1, ds: niceStep(d1 - d0, Math.max(3, pw / 90)), zs: niceStep(z1 - z0, Math.max(3, ph / 50)) };
}
function pointColor(i, mode, out) {
  if (mode === 'rgb') { out[0] = profile.rgb[3 * i]; out[1] = profile.rgb[3 * i + 1]; out[2] = profile.rgb[3 * i + 2]; return; }
  let t;
  if (mode === 'z') t = (profile.z[i] - profile.zl) / ((profile.zh - profile.zl) || 1);
  else t = 1 - Math.abs(profile.off[i]) / (profile.width / 2);
  t = Math.min(1, Math.max(0, t));
  const st = mode === 'z' ? [[46,110,160],[74,168,120],[230,220,120],[214,130,60],[245,245,245]]
                          : [[200,200,200],[150,170,190],[70,120,180],[20,60,140],[10,30,90]];
  const p = t * 4, k = Math.min(3, Math.floor(p)), f = p - k;
  for (let c = 0; c < 3; c++) out[c] = st[k][c] + (st[k + 1][c] - st[k][c]) * f;
}

function render(ctx, W, H, v, opts = {}) {
  const s = opts.scale || 1;
  const Lo = layout(W / s, H / s, v);
  ctx.save(); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.scale(s, s);
  ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
  // grille
  ctx.strokeStyle = '#ebe9e3'; ctx.lineWidth = 1; ctx.fillStyle = '#6b736e';
  ctx.textAlign = 'right';
  for (let z = Math.ceil(Lo.z0 / Lo.zs) * Lo.zs; z <= Lo.z1; z += Lo.zs) {
    const y = Math.round(Lo.sy(z)) + 0.5; ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(PAD.l + Lo.pw, y); ctx.stroke();
    ctx.fillText(z.toFixed(Lo.zs < 1 ? (Lo.zs < 0.1 ? 2 : 1) : 0), PAD.l - 6, y);
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let d = Math.ceil(Lo.d0 / Lo.ds) * Lo.ds; d <= Lo.d1; d += Lo.ds) {
    const x = Math.round(Lo.sx(d)) + 0.5; ctx.beginPath(); ctx.moveTo(x, PAD.t); ctx.lineTo(x, PAD.t + Lo.ph); ctx.stroke();
    ctx.fillText(d.toFixed(Lo.ds < 1 ? (Lo.ds < 0.1 ? 2 : 1) : 0), x, PAD.t + Lo.ph + 6);
  }
  ctx.fillStyle = '#1d2320';
  ctx.fillText('Distance depuis A [m]', PAD.l + Lo.pw / 2, PAD.t + Lo.ph + 20);
  ctx.save(); ctx.translate(14, PAD.t + Lo.ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'middle';
  ctx.fillText('Altitude [m]', 0, 0); ctx.restore();
  ctx.restore();

  // points (ImageData)
  if (profile?.n) {
    const img = ctx.getImageData(0, 0, W, H), px = img.data;
    const x0 = PAD.l * s, x1 = (PAD.l + Lo.pw) * s, y0 = PAD.t * s, y1 = (PAD.t + Lo.ph) * s;
    const ps = Math.max(1, Math.round((opts.pt || 2) * s)), col = [0, 0, 0], mode = ui.color.value;
    for (let i = 0; i < profile.n; i++) {
      const X = Math.round(Lo.sx(profile.d[i]) * s), Y = Math.round(Lo.sy(profile.z[i]) * s);
      if (X < x0 || X >= x1 - ps || Y < y0 || Y >= y1 - ps) continue;
      pointColor(i, mode, col);
      for (let a = 0; a < ps; a++) for (let b = 0; b < ps; b++) {
        const o = ((Y + a) * W + X + b) * 4; px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2]; px[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  ctx.save(); ctx.scale(s, s);
  // enveloppe
  ctx.beginPath(); ctx.rect(PAD.l, PAD.t, Lo.pw, Lo.ph); ctx.clip();
  ctx.strokeStyle = 'rgba(194,65,12,.8)'; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
  for (const line of envelope(ui.env.value)) {
    ctx.beginPath(); line.forEach(([d, z], k) => k ? ctx.lineTo(Lo.sx(d), Lo.sy(z)) : ctx.moveTo(Lo.sx(d), Lo.sy(z))); ctx.stroke();
  }
  // sommets intermédiaires de l'axe
  ctx.setLineDash([4, 4]); ctx.strokeStyle = '#9aa39d'; ctx.lineWidth = 1;
  profile?.segs.slice(1).forEach(sg => { const x = Lo.sx(sg.cum); ctx.beginPath(); ctx.moveTo(x, PAD.t); ctx.lineTo(x, PAD.t + Lo.ph); ctx.stroke(); });
  ctx.restore(); ctx.save(); ctx.scale(s, s);
  ctx.strokeStyle = '#1d2320'; ctx.lineWidth = 1; ctx.strokeRect(PAD.l + 0.5, PAD.t + 0.5, Lo.pw, Lo.ph);
  ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = '#c2410c'; ctx.textBaseline = 'top';
  ctx.textAlign = 'left'; ctx.fillText('A', Lo.sx(0) + 4, PAD.t + 4);
  ctx.textAlign = 'right'; ctx.fillText('B', Lo.sx(profile.length) - 4, PAD.t + 4);
  ctx.restore();
  return Lo;
}

let rafPending = false;
function drawProfile() {
  if (rafPending) return; rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    if (!profile || !view) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    render(cv.getContext('2d', { willReadFrequently: true }), cv.width, cv.height, view, { scale: dpr, pt: profile.n > 150000 ? 1.5 : 2 });
  });
}
new ResizeObserver(drawProfile).observe(cv);
ui.scale.onchange = () => { resetView(); drawProfile(); };
ui.color.onchange = ui.env.onchange = drawProfile;
document.getElementById('profClose').onclick = clearCut;

// zoom / pan / survol
let drag = null, hoverMk = null;
cv.addEventListener('wheel', e => {
  if (!view) return; e.preventDefault();
  const Lo = layout(cv.clientWidth, cv.clientHeight, view), r = cv.getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  const d = view.cd + (mx - PAD.l - Lo.pw / 2) / view.kx, z = view.cz - (my - PAD.t - Lo.ph / 2) / view.ky;
  const f = Math.exp(-e.deltaY * 0.0015);
  view.kx *= f; view.ky *= f;
  view.cd = d - (mx - PAD.l - Lo.pw / 2) / view.kx; view.cz = z + (my - PAD.t - Lo.ph / 2) / view.ky;
  drawProfile();
}, { passive: false });
cv.addEventListener('mousedown', e => { if (view) { drag = { x: e.clientX, y: e.clientY, cd: view.cd, cz: view.cz }; cv.style.cursor = 'grabbing'; } });
window.addEventListener('mouseup', () => { drag = null; cv.style.cursor = ''; });
cv.addEventListener('dblclick', () => { resetView(); drawProfile(); });
cv.addEventListener('mousemove', e => {
  if (!view || !profile) return;
  if (drag) { view.cd = drag.cd - (e.clientX - drag.x) / view.kx; view.cz = drag.cz + (e.clientY - drag.y) / view.ky; drawProfile(); }
  const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const Lo = layout(cv.clientWidth, cv.clientHeight, view);
  if (mx < PAD.l || mx > PAD.l + Lo.pw || my < PAD.t || my > PAD.t + Lo.ph) { cv.dispatchEvent(new Event('mouseleave')); return; }
  const d = view.cd + (mx - PAD.l - Lo.pw / 2) / view.kx, z = view.cz - (my - PAD.t - Lo.ph / 2) / view.ky;
  cursorEl.style.display = 'block';
  cursorEl.textContent = `d ${fmt(d)} m · Z ${fmt(z)} m`;
  cursorEl.style.left = Math.min(mx + 12, cv.clientWidth - 160) + 'px'; cursorEl.style.top = (my - 28) + 'px';
  if (d >= 0 && d <= profile.length) {
    const ll = toLL(...along(d));
    if (hoverMk) hoverMk.setLatLng(ll);
    else hoverMk = L.circleMarker(ll, { radius: 5, color: '#0f766e', fillColor: '#0f766e', fillOpacity: 1, interactive: false }).addTo(map);
  }
});
cv.addEventListener('mouseleave', () => { cursorEl.style.display = 'none'; if (hoverMk) { map.removeLayer(hoverMk); hoverMk = null; } });

// ---------- Exports ----------
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const axisTxt = () => profile.axis.map(p => `(${p[0].toFixed(2)} / ${p[1].toFixed(2)})`).join(' → ');

const exporters = {
  csv() {
    const L_ = ['distance_m;E_LV95;N_LV95;Z_m;ecart_axe_m;R;G;B'];
    const idx = [...profile.d.keys()].sort((a, b) => profile.d[a] - profile.d[b]);
    for (const i of idx) L_.push(`${profile.d[i].toFixed(3)};${profile.x[i].toFixed(3)};${profile.y[i].toFixed(3)};${profile.z[i].toFixed(3)};${profile.off[i].toFixed(3)};${profile.rgb[3*i]};${profile.rgb[3*i+1]};${profile.rgb[3*i+2]}`);
    download(`coupe_${stamp()}.csv`, '﻿' + L_.join('\r\n'), 'text/csv');
  },
  png() {
    const W = 2400, H = 1100, head = 90, c = document.createElement('canvas'); c.width = W; c.height = H + head;
    const ctx = c.getContext('2d');
    const v2 = { ...view };   // conserve le cadrage actuel
    const sub = document.createElement('canvas'); sub.width = W; sub.height = H;
    const vv = { cd: v2.cd, cz: v2.cz, kx: v2.kx * (W / 2 - PAD.l - PAD.r) / (cv.clientWidth - PAD.l - PAD.r),
                 ky: v2.ky * (H / 2 - PAD.t - PAD.b) / (cv.clientHeight - PAD.t - PAD.b) };
    if (ui.scale.value !== 'fit') vv.ky = vv.kx * (+ui.scale.value);
    render(sub.getContext('2d'), W, H, vv, { scale: 2, pt: 1.5 });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H + head);
    ctx.fillStyle = '#1d2320'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.fillText('Profil en travers — Villa Sugiez', 40, 48);
    ctx.font = '22px system-ui, sans-serif'; ctx.fillStyle = '#6b736e';
    ctx.fillText(`Axe ${axisTxt()} · L = ${fmt(profile.length)} m · couloir ${fmt(profile.width)} m · ${ui.scale.selectedOptions[0].text} · LV95 / LN02`, 40, 80);
    ctx.drawImage(sub, 0, head);
    c.toBlob(b => download(`coupe_${stamp()}.png`, b), 'image/png');
  },
  svg() {
    const W = 1600, H = 700, Lo = layout(W, H, (() => {
      const v = { ...view }; v.kx *= (W - PAD.l - PAD.r) / (cv.clientWidth - PAD.l - PAD.r);
      v.ky = ui.scale.value === 'fit' ? v.ky * (H - PAD.t - PAD.b) / (cv.clientHeight - PAD.t - PAD.b) : v.kx * (+ui.scale.value);
      return v; })());
    const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + 50}" viewBox="0 -50 ${W} ${H + 50}" font-family="Helvetica,Arial,sans-serif" font-size="11">`,
      `<rect x="0" y="-50" width="${W}" height="${H + 50}" fill="#fff"/>`,
      `<text x="${PAD.l}" y="-26" font-size="18" font-weight="bold">Profil en travers — Villa Sugiez</text>`,
      `<text x="${PAD.l}" y="-8" fill="#6b736e">Axe ${axisTxt()} · L = ${fmt(profile.length)} m · couloir ${fmt(profile.width)} m · LV95 / LN02</text>`,
      `<g stroke="#ebe9e3">`];
    const lab = [];
    for (let z = Math.ceil(Lo.z0 / Lo.zs) * Lo.zs; z <= Lo.z1; z += Lo.zs) { const y = Lo.sy(z).toFixed(1);
      o.push(`<line x1="${PAD.l}" x2="${PAD.l + Lo.pw}" y1="${y}" y2="${y}"/>`);
      lab.push(`<text x="${PAD.l - 6}" y="${y}" text-anchor="end" dominant-baseline="middle" fill="#6b736e">${z.toFixed(Lo.zs < 1 ? 1 : 0)}</text>`); }
    for (let d = Math.ceil(Lo.d0 / Lo.ds) * Lo.ds; d <= Lo.d1; d += Lo.ds) { const x = Lo.sx(d).toFixed(1);
      o.push(`<line y1="${PAD.t}" y2="${PAD.t + Lo.ph}" x1="${x}" x2="${x}"/>`);
      lab.push(`<text x="${x}" y="${PAD.t + Lo.ph + 16}" text-anchor="middle" fill="#6b736e">${d.toFixed(Lo.ds < 1 ? 1 : 0)}</text>`); }
    o.push('</g>', ...lab);
    o.push(`<defs><clipPath id="c"><rect x="${PAD.l}" y="${PAD.t}" width="${Lo.pw}" height="${Lo.ph}"/></clipPath></defs><g clip-path="url(#c)">`);
    // points regroupés par cellule de 1.5 px pour limiter la taille
    const cell = 1.5, seen = new Map(), col = [0, 0, 0];
    for (let i = 0; i < profile.n; i++) {
      const cx = Math.floor(Lo.sx(profile.d[i]) / cell), cy = Math.floor(Lo.sy(profile.z[i]) / cell), k = cx * 100000 + cy;
      if (seen.has(k)) continue; pointColor(i, ui.color.value, col);
      seen.set(k, `<rect x="${(cx * cell).toFixed(1)}" y="${(cy * cell).toFixed(1)}" width="${cell}" height="${cell}" fill="rgb(${col.map(Math.round)})"/>`);
    }
    o.push(...seen.values());
    for (const line of envelope(ui.env.value))
      o.push(`<polyline fill="none" stroke="#c2410c" stroke-width="1.6" points="${line.map(([d, z]) => Lo.sx(d).toFixed(1) + ',' + Lo.sy(z).toFixed(1)).join(' ')}"/>`);
    o.push('</g>', `<rect x="${PAD.l}" y="${PAD.t}" width="${Lo.pw}" height="${Lo.ph}" fill="none" stroke="#1d2320"/>`,
      `<text x="${PAD.l + Lo.pw / 2}" y="${H - 4}" text-anchor="middle">Distance depuis A [m]</text>`,
      `<text transform="translate(14 ${PAD.t + Lo.ph / 2}) rotate(-90)" text-anchor="middle">Altitude [m]</text>`, '</svg>');
    download(`coupe_${stamp()}.svg`, o.join('\n'), 'image/svg+xml');
  },
  dxf2d() { download(`coupe_2D_${stamp()}.dxf`, dxf(false), 'application/dxf'); },
  dxf3d() { download(`coupe_3D_${stamp()}.dxf`, dxf(true), 'application/dxf'); },
};

// DXF R12 ASCII (lisible par AutoCAD, QGIS, LibreCAD, BricsCAD…)
function dxf(is3d) {
  const o = ['0', 'SECTION', '2', 'ENTITIES'], f = v => v.toFixed(4);
  const pt = (layer, x, y, z, col) => o.push('0', 'POINT', '8', layer, '62', col, '10', f(x), '20', f(y), '30', f(z));
  const line = (layer, a, b, col) => o.push('0', 'LINE', '8', layer, '62', col, '10', f(a[0]), '20', f(a[1]), '30', f(a[2] || 0), '11', f(b[0]), '21', f(b[1]), '31', f(b[2] || 0));
  const poly = (layer, pts, col, three) => {
    o.push('0', 'POLYLINE', '8', layer, '62', col, '66', '1', '10', '0', '20', '0', '30', '0', '70', three ? '8' : '0');
    for (const p of pts) o.push('0', 'VERTEX', '8', layer, '10', f(p[0]), '20', f(p[1]), '30', f(p[2] || 0), '70', three ? '32' : '0');
    o.push('0', 'SEQEND', '8', layer);
  };
  const text = (layer, x, y, h, s, col) => o.push('0', 'TEXT', '8', layer, '62', col, '10', f(x), '20', f(y), '30', '0', '40', f(h), '1', s);
  const env = envelope(ui.env.value);
  if (is3d) {
    for (let i = 0; i < profile.n; i++) pt('COUPE_POINTS', profile.x[i], profile.y[i], profile.z[i], '8');
    poly('COUPE_AXE', profile.axis.map(p => [p[0], p[1], 0]), '1', false);
    for (const l of env) poly('COUPE_LIGNE', l.map(([d, z]) => [...along(d), z]), '1', true);
  } else {
    // repère : distance horizontale = X, altitude = Y (échelle 1:1, en mètres)
    for (let i = 0; i < profile.n; i++) pt('PROFIL_POINTS', profile.d[i], profile.z[i], 0, '8');
    for (const l of env) poly('PROFIL_LIGNE', l, '1', false);
    const z0 = Math.floor(profile.zl), z1 = Math.ceil(profile.zh), L_ = profile.length;
    for (let z = z0; z <= z1; z++) { line('PROFIL_CADRE', [0, z], [L_, z], '9'); text('PROFIL_CADRE', -1.6, z - 0.1, 0.2, z.toFixed(0), '7'); }
    for (let d = 0; d <= L_ + 1e-6; d += (L_ > 40 ? 5 : 1)) { line('PROFIL_CADRE', [d, z0], [d, z0 - 0.3], '7'); text('PROFIL_CADRE', d - 0.1, z0 - 0.7, 0.2, d.toFixed(0), '7'); }
    line('PROFIL_CADRE', [0, z0], [L_, z0], '7');
    text('PROFIL_CADRE', 0, z1 + 0.6, 0.35, `Profil Villa Sugiez - axe ${axisTxt()} - couloir ${profile.width} m`, '7');
    text('PROFIL_CADRE', -0.2, z1 + 0.15, 0.3, 'A', '1'); text('PROFIL_CADRE', L_ - 0.2, z1 + 0.15, 0.3, 'B', '1');
  }
  o.push('0', 'ENDSEC', '0', 'EOF');
  return o.join('\r\n');
}
document.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => { if (profile?.n) exporters[b.dataset.exp](); });
})();
