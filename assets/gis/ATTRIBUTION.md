# Ginatilan 3D GIS data

Mapzen terrain and buildings were accessed 25 November 2026. Satellite imagery was
accessed 9 December 2026. The browser serves these public secondary datasets
from the local project and makes no imagery-provider requests at runtime.

## Terrain

### Live 3D — NASA SRTM

NASA JPL (2013). [NASA Shuttle Radar Topography Mission Global 1 arc second,
Version 3](https://doi.org/10.5067/MEaSUREs/SRTM/SRTMGL1.003). Distributed by
NASA LP DAAC. The collection covers 11–21 February 2000. Version 3 includes
void filling. The user supplied the extracted Earthdata tile for processing
on 17 December 2026. See the [NASA data use policy](https://earthdata.nasa.gov/earth-observation-data/data-use-policy).

- [Earthdata Search](https://search.earthdata.nasa.gov/search?portal=edsc&p=C2763266360-LPCLOUD)
  and [CMR collection C2763266360-LPCLOUD](https://cmr.earthdata.nasa.gov/search/concepts/C2763266360-LPCLOUD.umm_json)
- [Granule G2821149376-LPCLOUD](https://cmr.earthdata.nasa.gov/search/concepts/G2821149376-LPCLOUD.umm_json)
  and [N09E123.SRTMGL1.hgt.zip](https://data.lpdaac.earthdatacloud.nasa.gov/lp-prod-protected/SRTMGL1.003/N09E123.SRTMGL1.hgt/N09E123.SRTMGL1.hgt.zip)
  (Earthdata Login required for the source download)
- [SRTM user guide](https://lpdaac.usgs.gov/documents/179/SRTM_User_Guide_V3.pdf)
  and [USGS coordinate and vertical references](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-shuttle-radar-topography-mission-srtm)

The input is a 3601 × 3601 signed big-endian 16-bit HGT. The northwest
post is at 123° E, 10° N. Rows run south and columns run east at one
arc-second intervals. Horizontal coordinates are WGS84 geographic
(EPSG:4326). Heights are metres relative to the EGM96 geoid at 1×.
The original tile SHA-256 is recorded in `srtm.json` for reproducibility.
It was measured locally. The catalog did not supply a matching file hash.

`tools/prepare_srtm.py` retains all 305 × 286 original posts inside the
satellite bounds without resampling. The crop contains no −32768 voids.
The processor rejects any void in the crop and keeps negative heights.
The local `srtm.json` snapshot needs no login at runtime. The app verifies
its SHA-256 before displaying it. A missing or invalid grid falls back to
Mapzen, followed by the existing flat scene if both visual assets fail.

SRTM can reflect vegetation, buildings and processing artifacts. It cannot
establish survey elevations, road grades or the present height of a bridge.
Routing still uses the road graph. Terrain-aware speed and fuel use `terrain.json`.
See [the comparison and reproduction notes](../../docs/SRTM_REVIEW.md).

### Mapzen travel model and visual fallback

Mapzen terrain, hosted by the AWS Open Data program. SRTM and GMTED2010 terrain
data courtesy of the U.S. Geological Survey. Global ETOPO1 terrain data:
DOC/NOAA/NESDIS/NCEI, National Centers for Environmental Information, NESDIS,
NOAA, U.S. Department of Commerce. This U.S. Government source material is not
subject to copyright protection within the United States.

- [Dataset registry and access](https://registry.opendata.aws/terrain-tiles/)
- [Provider attribution and source-specific terms](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- [Data sources](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md)
- [Terrarium encoding](https://github.com/tilezen/joerd/blob/master/docs/formats.md)

The registry supplies source-specific attribution requirements rather than one
blanket license. The global USGS/NOAA sources applicable to this area are
described in the provider's attribution document. The precise mix at each pixel
is not independently established. Retain these credits when distributing the
local extract or screenshots; additional regional extracts require checking
their source terms too. No endorsement by USGS, NOAA, Mapzen or AWS is implied.

Two original PNGs at zoom 12, x=3450 and 3451, y=1938, are preserved with URLs
and SHA-256 in `terrain.json`. Terrarium heights decode as
`R * 256 + G + B / 256 - 32768` metres. Source pixels are located in Web
Mercator; `tools/prepare_gis.py` uses inverse geographical lookup and pixel-center
bilinear resampling to produce a 161×161 longitude/latitude grid. The browser
interpolates the same triangles it renders. Values are rounded to 0.01 m for
storage; this is **not** centimetre accuracy. Grid spacing is approximately
58 m east-west and 55 m north-south; source zoom-12 pixel spacing is about 38 m.
Resampling cannot improve source resolution. Terrain vertical scale is 1×.
Vertical datum, acquisition epoch, local accuracy and bare-earth quality have
not been independently validated. Negative coastal heights are retained. The
rectangular terrain patch includes offshore context and is **not a land mask**;
its tint does not classify water, vegetation or hazards.

## Satellite imagery

© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021)
processed by ESA WorldCover consortium. The 2021 Sentinel-2 L2A RGBNIR annual
median true-colour view has approximately 10 m source resolution. The nearest
roads and buildings are independent GIS layers over historical imagery. The
single 960 × 912 PNG is a WGS84 crop via Terrascope MapProxy WMS. It is displayed
at its original geographic coordinates. The SRTM texture and vegetation guide use the subregion between the outermost retained elevation posts. The WMS request, bounds, dimensions
and SHA-256 are in `imagery.json`. The app applies lighting to the texture.

- [ESA WorldCover imagery, citation and licensing](https://esa-worldcover.org/en/data-access)
- [Terrascope MapProxy documentation](https://docs.terrascope.be/Developers/WebServices/OGC/MapProxy.html)
- [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/)

The WorldCover source is open access. A single licensed crop is stored locally
with attribution. The demo requires no provider account, key, billing or live
tile requests. Tree placement uses green imagery pixels as a visual guide, with
mapped road and building buffers. Tree positions, species, sizes and density
are illustrative.

## Buildings

© OpenStreetMap contributors, available under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
See [OSM copyright and attribution](https://www.openstreetmap.org/copyright).
The raw response and derived footprint extract remain available here under
ODbL; preserve attribution and applicable share-alike obligations when sharing
modified databases. Software licensing is separate from data licensing.

`osm-buildings-source.json` is the original Overpass response.
`buildings.geojson` preserves way IDs, tags and coordinates. Its metadata records
the exact bounding-box query, endpoint and OSM database timestamp
`2026-11-25T10:52:25Z`. There are 286 closed building ways. Relations, building
parts and completeness validation are outside this bounded POC. These ways are
not a count of all real Ginatilan buildings; the box also includes context.

None has a usable `height` tag. Three have `building:levels`, rendered with an
assumed 3 m per level; the other 283 use an assumed 6 m. Building walls extend from below the lowest
sampled edge to a roof above the highest sampled point to reduce floating
on hillsides. Live 3D gives eligible four-sided footprints pitched roofs,
trim and openings. Other footprints retain a flat roof. Roof colours, roof shape and rendered height are
illustrative. A usable future OSM height tag appears with a blue roof and
remains an unverified tag.

## Original project datasets and software

The original road and boundary files are unchanged. Roads: OpenStreetMap
contributors, per supplied documentation. Boundary: geoBoundaries, per supplied
documentation; the original release, license variant and accuracy are not
independently established. Resolve boundary provenance before a public data
release. Bundled Three.js 0.170.0 and OrbitControls retain their existing MIT
license in `vendor/README.txt`. No new third-party software is installed.

## Barangays and landmark references

The offline `barangays.geojson` is the unchanged Ginatilan member
`geojson/municities/hires/bgysubmuns-municity-702225000.0.1.json` of James
Faeldon's [Philippines JSON Maps v1.1.1](https://github.com/faeldon/philippines-json-maps/releases/tag/v1.1.1).
The [GeoJSON high-resolution archive](https://github.com/faeldon/philippines-json-maps/releases/download/v1.1.1/geojson-hires.zip)
had SHA-256 `d6aedda878af0884f112d992183639df61f5e74af380cf71a589055f9437a348`.
See [source release v1.0.1](https://github.com/faeldon/philippines-psgc-shapefiles/tree/v1.0.1)
and the [release manifest](https://github.com/faeldon/philippines-json-maps/blob/v1.1.1/latest/manifest.json).

Credit the National Mapping and Resource Information Authority (NAMRIA) and
Philippine Statistics Authority (PSA) via [OCHA Philippines COD-AB](https://data.humdata.org/dataset/cod-ab-phl),
[CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/).
The upstream project matched the 6 November 2023 geometry to 3Q 2026 PSGC
names and codes, reprojected it to WGS84 and simplified it to 10% of vertices.
All 14 features have source geometry and municipal PSGC 0702225000.
These indicative boundaries are for orientation only. Their agreement with
surveyed limits, the existing municipal outline, satellite pixels and road
centrelines is unverified. A crossing can therefore appear early or late.
The app uses polygon containment, excludes shared edges and holes, and
leaves ambiguous or missing coverage unassigned.

`landmarks.json` is a separate ODbL extract from the existing 25 November
2026 OpenStreetMap building data above. © OpenStreetMap contributors.
Each ID is the source way number, viewable at
[OpenStreetMap](https://www.openstreetmap.org/way/958713846) by substituting
that ID in the URL. Names retain source spellings, including Cañorong where
the boundary dataset says Canorong. The 14 points are interior label anchors
computed by `labelPoint` in `web/places.mjs` and checked against the source
ways in `test_places.mjs`. They approximate mapped buildings. They do not
identify entrances, field-verified facilities, or approved relief sites.
Distances are approximate straight-line offsets to the nearest included
landmark. Vehicle coordinates reflect the simulated road position.
No Google Maps assets, screenshot coordinates or private LGU data were used.

### Planning candidates

The landmark extract includes the three additional in-boundary covered courts
at Anao, Cagsing and Cañorong. Types come from OSM town hall tags and the
covered court names. The app checks each anchor against both local boundary
layers before considering it for planning. The closest Python graph node
within 100 m is used, following the distance and tie rule in
`lgu_scenario.snap`. The straight-line gap is shown separately and excluded
from routing, time, distance and fuel. The node is a planning assumption.
Only Python route checks establish model reachability under selected closures.
The building, road access, current availability, official relief role and
historical use are unverified. Covered-court slabs, facades, bays and other
architectural details are illustrative. Manual staging models are offset
symbols and do not represent additional surveyed buildings or roads.

### Philippines JSON Maps license

MIT License

Copyright (c) James Faeldon.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
