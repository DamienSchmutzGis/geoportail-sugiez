"""Découpe une image RGBA géoréférencée (EPSG:2056) en tuiles WebP
sur la grille WMTS LV95 de swisstopo (origine 2420000/1350000, tuiles 256 px)."""
import os, math, numpy as np, cv2
from PIL import Image

ORIGIN_X, ORIGIN_Y, TS = 2420000.0, 1350000.0, 256
RES = [4000, 3750, 3500, 3250, 3000, 2750, 2500, 2250, 2000, 1750, 1500, 1250,
       1000, 750, 650, 500, 250, 100, 50, 20, 10, 5, 2.5, 2, 1.5, 1, 0.5, 0.25,
       0.1, 0.05, 0.025, 0.0125, 0.00625]


def tile_image(rgba, left, top, sres, outdir, zmin, zmax, quality=80):
    """rgba: HxWx4 uint8 ; left/top: coin haut-gauche (m) ; sres: taille pixel (m)."""
    H, W = rgba.shape[:2]
    right, bottom = left + W * sres, top - H * sres
    # pyramide source par facteurs 2 (INTER_AREA)
    pyr = [(rgba, sres)]
    while pyr[-1][0].shape[0] > 512:
        a, r = pyr[-1]
        pyr.append((cv2.resize(a, (a.shape[1] // 2, a.shape[0] // 2), interpolation=cv2.INTER_AREA), r * 2))
    count = 0
    for z in range(zmin, zmax + 1):
        r = RES[z]
        src, srs = [p for p in pyr if p[1] <= r * 1.0001][-1] if pyr[0][1] <= r else pyr[0]
        c0 = math.floor((left - ORIGIN_X) / (TS * r)); c1 = math.floor((right - ORIGIN_X) / (TS * r))
        r0 = math.floor((ORIGIN_Y - top) / (TS * r)); r1 = math.floor((ORIGIN_Y - bottom) / (TS * r))
        mx0 = ORIGIN_X + c0 * TS * r; my0 = ORIGIN_Y - r0 * TS * r
        Wt, Ht = (c1 - c0 + 1) * TS, (r1 - r0 + 1) * TS
        # pixel cible (u,v) -> pixel source : x_src = (mx0 + (u+.5) r - left)/srs - .5
        k = r / srs
        M = np.array([[k, 0, (mx0 - left) / srs + 0.5 * k - 0.5],
                      [0, k, (top - my0) / srs + 0.5 * k - 0.5]], dtype=np.float64)
        mosaic = cv2.warpAffine(src, M, (Wt, Ht), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                                borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        for i, row in enumerate(range(r0, r1 + 1)):
            for j, col in enumerate(range(c0, c1 + 1)):
                t = mosaic[i * TS:(i + 1) * TS, j * TS:(j + 1) * TS]
                if t[..., 3].max() == 0:
                    continue
                d = os.path.join(outdir, str(z), str(col)); os.makedirs(d, exist_ok=True)
                Image.fromarray(t, "RGBA").save(os.path.join(d, f"{row}.webp"), quality=quality, method=4)
                count += 1
        print(f"z{z} res {r} m : {(r1-r0+1)*(c1-c0+1)} tuiles max", flush=True)
    return count
