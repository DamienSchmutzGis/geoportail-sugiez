"""Tuilage de l'orthophoto (GeoTIFF RGBA en EPSG:2056) vers data/ortho.
Usage : python ortho.py mon_ortho.tif ../data/ortho"""
import sys, os, numpy as np, rasterio
sys.path.insert(0, os.path.dirname(__file__))
from tiler import tile_image

src, out = sys.argv[1], sys.argv[2]
with rasterio.open(src) as r:
    assert r.crs.to_epsg() == 2056, "L'orthophoto doit être en LV95 (EPSG:2056)"
    a = r.read()
    if a.shape[0] == 3:  # pas d'alpha : on rend transparent le noir pur
        a = np.concatenate([a, ((a.sum(0) > 0) * 255).astype(np.uint8)[None]])
    a = np.ascontiguousarray(np.transpose(a[:4], (1, 2, 0)))
    print(tile_image(a, r.bounds.left, r.bounds.top, r.res[0], out, 21, 32, quality=82), "tuiles")
