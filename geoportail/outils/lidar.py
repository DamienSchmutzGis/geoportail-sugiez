"""Prépare le nuage LiDAR pour le web :
 - MNS 5 cm (+ ombrage coloré tuilé) et grille d'altitude binaire pour le curseur
 - tuiles de points 4 m x 4 m (binaires compacts) pour l'outil de coupe
 - sous-échantillon pour la vue 3D"""
import sys, os, json, math, numpy as np, cv2, laspy
sys.path.insert(0, os.path.dirname(__file__))
from tiler import tile_image

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
las = laspy.read(SRC)
X = np.asarray(las.x); Y = np.asarray(las.y); Z = np.asarray(las.z)
R, G, B = (np.asarray(las.red), np.asarray(las.green), np.asarray(las.blue))
if max(R.max(), G.max(), B.max()) > 255:
    R, G, B = R >> 8, G >> 8, B >> 8
R, G, B = R.astype(np.uint8), G.astype(np.uint8), B.astype(np.uint8)
N = len(X)
zmin, zmax = float(Z.min()), float(Z.max())
print(N, "points, Z", zmin, zmax)

# ---------- MNS ----------
CELL = 0.05
left = math.floor(X.min() / CELL) * CELL; top = math.ceil(Y.max() / CELL) * CELL
W = int(math.ceil((X.max() - left) / CELL)) + 1; H = int(math.ceil((top - Y.min()) / CELL)) + 1
ci = ((X - left) / CELL).astype(np.int64); ri = ((top - Y) / CELL).astype(np.int64)
dsm = np.full(H * W, -np.inf, np.float32)
np.maximum.at(dsm, ri * W + ci, Z.astype(np.float32))
dsm = dsm.reshape(H, W)
has = np.isfinite(dsm)
foot = cv2.morphologyEx(has.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)).astype(bool)
d0 = np.where(has, dsm, zmin).astype(np.float32)
dsm_f = cv2.inpaint(d0, ((~has) & foot).astype(np.uint8), 3, cv2.INPAINT_TELEA)
dsm_f[~foot] = np.nan
print("MNS", W, "x", H)

# ombrage
zz = np.where(foot, dsm_f, np.nanmean(dsm_f)).astype(np.float32)
zz = cv2.GaussianBlur(zz, (3, 3), 0)
gx = cv2.Sobel(zz, cv2.CV_32F, 1, 0, ksize=3) / (8 * CELL)
gy = cv2.Sobel(zz, cv2.CV_32F, 0, 1, ksize=3) / (8 * CELL)
slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(-gx, gy)
az, alt = math.radians(315), math.radians(45)
hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect - math.pi / 2)
hs = np.clip(hs, 0, 1)
# rampe hypsométrique
stops = np.array([[0, 46, 110, 160], [0.25, 74, 168, 120], [0.5, 230, 220, 120],
                  [0.75, 214, 130, 60], [1, 245, 245, 245]], np.float32)
lo, hi = np.nanpercentile(dsm_f, 1), np.nanpercentile(dsm_f, 99.5)
t = np.clip((zz - lo) / (hi - lo), 0, 1)
col = np.stack([np.interp(t, stops[:, 0], stops[:, k]) for k in (1, 2, 3)], -1)
shade = (0.35 + 0.65 * hs)[..., None]
rgb = np.clip(col * shade, 0, 255).astype(np.uint8)
rgba = np.dstack([rgb, (foot * 255).astype(np.uint8)])
tile_image(rgba, left, top, CELL, os.path.join(OUT, "mns"), 21, 30, quality=85)
cv2.imwrite("/tmp/mns_preview.png", cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA))

# grille d'altitude pour le curseur (uint16, mm au-dessus de zmin, 0 = vide)
g = np.where(foot, np.round((dsm_f - zmin) * 1000) + 1, 0).astype("<u2")
g.tofile(os.path.join(OUT, "mns.bin"))

# ---------- tuiles de points ----------
TILE = 4.0
os.makedirs(os.path.join(OUT, "pts"), exist_ok=True)
tx0 = math.floor(X.min() / TILE) * TILE; ty0 = math.floor(Y.min() / TILE) * TILE
tc = ((X - tx0) // TILE).astype(np.int32); tr = ((Y - ty0) // TILE).astype(np.int32)
key = tr.astype(np.int64) * 10000 + tc
order = np.argsort(key, kind="stable")
key_s = key[order]
uniq, starts, counts = np.unique(key_s, return_index=True, return_counts=True)
zq = np.round((Z - zmin) * 1000).astype("<u2")
tiles = []
for k, s, c in zip(uniq, starts, counts):
    idx = order[s:s + c]
    r_, c_ = int(k // 10000), int(k % 10000)
    ox, oy = tx0 + c_ * TILE, ty0 + r_ * TILE
    xq = np.round((X[idx] - ox) * 1000).clip(0, 65535).astype("<u2")
    yq = np.round((Y[idx] - oy) * 1000).clip(0, 65535).astype("<u2")
    buf = np.empty(c * 9, np.uint8)
    # bloc structuré : x,y,z en u16 (6 octets) puis r,g,b (3 octets) — en colonnes
    buf[:c * 6] = np.stack([xq, yq, zq[idx]], 1).view(np.uint8).reshape(-1)
    buf[c * 6:] = np.stack([R[idx], G[idx], B[idx]], 1).reshape(-1)
    buf.tofile(os.path.join(OUT, "pts", f"{c_}_{r_}.bin"))
    tiles.append([c_, r_, int(c)])
print(len(tiles), "tuiles de points")

# ---------- sous-échantillon 3D ----------
rng = np.random.default_rng(1)
n3 = min(N, 1_500_000)
sel = np.sort(rng.choice(N, n3, replace=False))
x0, y0 = float(X.min()), float(Y.min())
p = np.stack([np.round((X[sel] - x0) * 1000), np.round((Y[sel] - y0) * 1000), zq[sel]], 1).astype("<u2")
buf = np.concatenate([p.reshape(-1).view(np.uint8), np.stack([R[sel], G[sel], B[sel]], 1).reshape(-1)])
buf.tofile(os.path.join(OUT, "nuage3d.bin"))

meta = dict(
    crs="EPSG:2056", points=int(N), zmin=zmin, zmax=zmax,
    bounds=[float(X.min()), float(Y.min()), float(X.max()), float(Y.max())],
    mns=dict(left=left, top=top, cell=CELL, width=W, height=H, file="mns.bin"),
    pts=dict(x0=tx0, y0=ty0, size=TILE, tiles=tiles),
    nuage3d=dict(file="nuage3d.bin", count=int(n3), x0=x0, y0=y0),
)
json.dump(meta, open(os.path.join(OUT, "lidar.json"), "w"))
print("ok")
