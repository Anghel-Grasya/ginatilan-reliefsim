// Local tangent-plane approximation for a municipality-sized footprint.
// x = east, y = display height (not elevation), z = south. Units are metres.
export const EARTH_RADIUS_M = 6371000;

export function projection(origin) {
  const radians = Math.PI / 180;
  const eastScale = EARTH_RADIUS_M * radians * Math.cos(origin[1] * radians);
  const northScale = EARTH_RADIUS_M * radians;
  return {
    toLocal: ([lon, lat], height = 0) => [
      (lon - origin[0]) * eastScale, height, -(lat - origin[1]) * northScale,
    ],
    toGeographic: ([x, , z]) => [origin[0] + x / eastScale, origin[1] - z / northScale],
  };
}

export function polygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  if (geometry.type === 'GeometryCollection') return geometry.geometries.flatMap(polygons);
  return [];
}

export const ROAD_STYLES = {
  trunk: {color: '#f4d198', width: 23},
  secondary: {color: '#d7aba2', width: 19},
  tertiary: {color: '#b7cad6', width: 16},
  residential: {color: '#c9c5b9', width: 13},
  service: {color: '#9bbeb1', width: 11},
  unclassified: {color: '#b6aec6', width: 12},
  track: {color: '#aa9d75', width: 9},
};
