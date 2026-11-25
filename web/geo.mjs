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
  trunk: {color: '#ffc76b', width: 28},
  secondary: {color: '#f294c5', width: 24},
  tertiary: {color: '#9ec9ff', width: 20},
  residential: {color: '#f1f2e4', width: 15},
  service: {color: '#71d8cb', width: 13},
  unclassified: {color: '#a49cfa', width: 15},
  track: {color: '#b6c16a', width: 12},
};
