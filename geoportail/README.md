# Géoportail Villa Sugiez

Petit géoportail statique (aucun serveur nécessaire) : orthophoto drone, MNS ombré issu du nuage
de points, coupes avec exports et vue 3D. Tout est en **LV95 (EPSG:2056)**, sur la même grille de
tuiles que swisstopo, donc les fonds de plan officiels se superposent exactement.

## Fonctions

- Fonds swisstopo : carte nationale, SWISSIMAGE, mensuration officielle (en option)
- Orthophoto drone (pixel de 0,6 cm) et MNS ombré du LiDAR (5 cm), avec opacité réglable
- Coordonnées E/N et altitude sous le curseur
- **Coupe** : tracer un axe (clic par sommet, double-clic ou Entrée pour terminer, Échap pour annuler),
  largeur du couloir réglable. Le profil utilise **tous** les points du nuage (10,4 millions).
  - zoom molette, déplacement à la souris, double-clic pour recadrer
  - couleurs réelles / altitude / écart à l'axe, échelle 1:1 ou surhaussée
  - exports **CSV** (distance, E, N, Z, écart, RVB), **PNG**, **SVG**, **DXF 2D** (profil en mètres,
    distance en X et altitude en Y) et **DXF 3D** (points et ligne en coordonnées LV95)
- **Vue 3D** du nuage (1,5 million de points) avec le plan de coupe

## Mise en ligne sur GitHub Pages

Le dossier contient environ 1 700 fichiers (≈ 125 Mo) ; l'envoi par le site web de GitHub est limité
à 100 fichiers à la fois, donc passe par Git ou par GitHub Desktop.

```bash
cd geoportail
git init
git add .
git commit -m "Géoportail Villa Sugiez"
git branch -M main
git remote add origin https://github.com/<ton-compte>/geoportail-sugiez.git
git push -u origin main
```

Puis sur GitHub : **Settings → Pages → Source : Deploy from a branch → main / (root)**.
Le site sera disponible sous `https://<ton-compte>.github.io/geoportail-sugiez/` après une minute ou deux.

Pour tester en local : `python -m http.server` dans le dossier, puis ouvrir http://localhost:8000
(ouvrir `index.html` par double-clic ne fonctionne pas, le navigateur bloque le chargement des données).

> ⚠️ Un dépôt GitHub Pages gratuit est **public** : n'importe qui avec le lien voit l'orthophoto et
> le nuage de points de la parcelle.

## Structure

```
index.html, style.css, app.js, viewer3d.js   application
data/ortho/{z}/{x}/{y}.webp                  tuiles de l'orthophoto
data/mns/{z}/{x}/{y}.webp                    tuiles du MNS ombré
data/mns.bin                                 grille d'altitude 5 cm (curseur)
data/pts/{col}_{ligne}.bin                   points par carré de 4 m (outil de coupe)
data/nuage3d.bin                             sous-échantillon pour la 3D
data/lidar.json                              métadonnées
outils/                                      scripts Python pour régénérer les données
```

## Mettre à jour les données (nouveau vol)

```bash
pip install laspy rasterio numpy opencv-python-headless pillow
cd outils
python ortho.py mon_orthophoto.tif ../data/ortho
python lidar.py mon_nuage.las ../data
```

L'orthophoto et le LAS doivent être en EPSG:2056. Supprimer `data/ortho`, `data/mns` et `data/pts`
avant de relancer si l'emprise change.

Format d'un fichier `data/pts/*.bin` : `n` points, d'abord `n × (x, y, z)` en uint16 little-endian
(x, y en mm depuis le coin de la tuile, z en mm au-dessus de `zmin`), puis `n × (r, g, b)` en uint8.
