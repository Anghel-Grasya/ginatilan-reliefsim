// Align the DEM's outer posts with their geographic positions in a larger image.
export function imageryWindow(image, dem) {
  const dx = image.east - image.west, dy = image.north - image.south;
  if (!(image.west <= dem.west && dem.west < dem.east && dem.east <= image.east
      && image.south <= dem.south && dem.south < dem.north && dem.north <= image.north)) {
    throw new Error('Satellite imagery does not cover the terrain');
  }
  return {u: (dem.west - image.west) / dx, v: (dem.south - image.south) / dy,
    width: (dem.east - dem.west) / dx, height: (dem.north - dem.south) / dy};
}

// A regular longitude/latitude grid, north-to-south rows, real metres at 1x.
export function terrainSampler(data) {
  const {west, east, south, north} = data.bounds;
  if (!Number.isInteger(data.width) || !Number.isInteger(data.height)
      || data.width < 2 || data.height < 2 || !Array.isArray(data.heights)
      || data.heights.length !== data.width * data.height
      || ![west, east, south, north].every(Number.isFinite)
      || !(west < east && south < north) || !data.heights.every(Number.isFinite)) {
    throw new Error('Invalid terrain grid');
  }
  return ([lon, lat]) => {
    if (lon < west || lon > east || lat < south || lat > north) return null;
    const x = (lon - west) / (east - west) * (data.width - 1);
    const y = (north - lat) / (north - south) * (data.height - 1);
    const ix = Math.min(data.width - 2, Math.floor(x));
    const iy = Math.min(data.height - 2, Math.floor(y));
    const fx = x - ix, fy = y - iy;
    const h = (a, b) => data.heights[b * data.width + a];
    // Same diagonal as the rendered mesh; bilinear interpolation can put roads
    // below the triangular surface even when the source grid is identical.
    return fx + fy <= 1
      ? h(ix, iy) * (1 - fx - fy) + h(ix + 1, iy) * fx + h(ix, iy + 1) * fy
      : h(ix + 1, iy + 1) * (fx + fy - 1) + h(ix + 1, iy) * (1 - fy) + h(ix, iy + 1) * (1 - fx);
  };
}

function clipPolygon(polygon, distance) {
  const result = [];
  for (let i = 0; i < polygon.length; i++) {
    const previous = polygon[(i + polygon.length - 1) % polygon.length], current = polygon[i];
    const before = distance(previous), after = distance(current);
    if ((before < 0) !== (after < 0)) {
      const t = before / (before - after);
      result.push(previous.map((value, axis) => value + t * (current[axis] - value)));
    }
    if (after >= 0) result.push(current);
  }
  return result;
}

// Split a convex overlay at the terrain grid lines and the rendered diagonal.
// Each returned fragment sits on one plane, even across a sharp ridge.
export function drapePolygon(polygon, grid, height) {
  const corners = polygon.map(([x, z]) => [(x - grid.x) / grid.dx, (z - grid.z) / grid.dz]);
  const columns = corners.map(([x]) => x), rows = corners.map(([, z]) => z);
  const result = [];
  for (let row = Math.max(0, Math.floor(Math.min(...rows)));
    row < grid.height - 1 && row <= Math.floor(Math.max(...rows)); row++) {
    for (let column = Math.max(0, Math.floor(Math.min(...columns)));
      column < grid.width - 1 && column <= Math.floor(Math.max(...columns)); column++) {
      let cell = clipPolygon(corners, ([x]) => x - column);
      cell = clipPolygon(cell, ([x]) => column + 1 - x);
      cell = clipPolygon(cell, ([, z]) => z - row);
      cell = clipPolygon(cell, ([, z]) => row + 1 - z);
      const diagonal = ([x, z]) => column + row + 1 - x - z;
      const a = row * grid.width + column;
      const [nw, ne, sw, se] = [a, a + 1, a + grid.width, a + grid.width + 1].map(i => grid.heights[i]);
      for (const upper of [true, false]) {
        const fragment = clipPolygon(cell, point => (upper ? 1 : -1) * diagonal(point));
        if (fragment.length < 3) continue;
        const surface = fragment.map(([x, z]) => {
          const u = x - column, v = z - row;
          const y = upper ? nw + (ne - nw) * u + (sw - nw) * v
            : se + (sw - se) * (1 - u) + (ne - se) * (1 - v);
          return [grid.x + x * grid.dx, y + height, grid.z + z * grid.dz];
        });
        for (let i = 1; i < surface.length - 1; i++) result.push(surface[0], surface[i], surface[i + 1]);
      }
    }
  }
  return result;
}

export function buildingHeight(tags) {
  // Only plain metre values count as supplied heights; storeys are assumptions.
  if (/^\d+(\.\d+)?\s*(m)?$/.test(tags.height || '')) {
    const height = parseFloat(tags.height);
    if (height > 0 && height < 200) return {height, basis: 'OSM height tag (unverified)'};
  }
  const levels = Number(tags['building:levels']);
  if (levels > 0 && levels < 60) return {height: levels * 3, basis: 'OSM levels × assumed 3 m'};
  return {height: 6, basis: 'Assumed 6 m; no usable OSM height'};
}
