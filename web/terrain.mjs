// A regular longitude/latitude grid, north-to-south rows, real metres at 1x.
export function terrainSampler(data) {
  const {west, east, south, north} = data.bounds;
  if (data.width < 2 || data.height < 2 || data.heights.length !== data.width * data.height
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
