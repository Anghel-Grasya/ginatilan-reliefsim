# Ginatilan proof-of-concept data

Snapshot accessed 25 November 2026. These are public secondary data, not LGU
records or field measurements. No service is contacted at application runtime.

## Terrain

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
assumed 3 m per level; the other 283 use an assumed 6 m. All are tan in the
legend. Foundations use the mean corner elevation and can intersect or float
above sloping ground. Footprints are georeferenced; roof geometry and height
are not survey verified. No photorealistic imagery is included.

## Original project datasets and software

The original road and boundary files are unchanged. Roads: OpenStreetMap
contributors, per supplied documentation. Boundary: geoBoundaries, per supplied
documentation; the original release, license variant and accuracy are not
independently established. Resolve boundary provenance before a public data
release. Bundled Three.js 0.170.0 and OrbitControls retain their existing MIT
license in `vendor/README.txt`. No new third-party software is installed.
