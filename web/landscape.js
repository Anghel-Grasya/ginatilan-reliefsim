import {PAINT, CONCRETE, METAL, GLASS, WOOD, BRICK} from './materials.js';
import * as THREE from 'three';
import {drapePolygon, imageryWindow, terrainSampler} from './terrain.mjs';

async function loadGIS(file) {
  const response = await fetch(new URL('../assets/gis/' + file, import.meta.url));
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return response.json();
}

async function loadImagery(terrain) {
  const metadata = await loadGIS('imagery.json');
  if (metadata.crs !== 'EPSG:4326') throw new Error('Unexpected satellite projection');
  const {u, v, width, height} = imageryWindow(metadata.bounds, terrain.bounds);
  const source = new URL('../assets/gis/' + metadata.file, import.meta.url);
  const texture = await new THREE.TextureLoader().loadAsync(source.href).catch(() => {
    throw new Error('Could not load the bundled satellite image');
  });
  if (texture.image.width !== metadata.width || texture.image.height !== metadata.height) {
    texture.dispose();
    throw new Error('Unexpected satellite image dimensions');
  }
  texture.offset.set(u, v);
  texture.repeat.set(width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Only Live 3D opts into SRTM. Python and the planning views keep terrain.json.
async function loadElevation(world, message, live) {
  function checked(terrain, source) {
    const sample = terrainSampler(terrain);
    if (world.nodes.some(point => sample(point) === null)) throw new Error('Terrain does not cover the road network');
    return {terrain, sample, source};
  }
  if (live) {
    try {
      const response = await fetch(new URL('../assets/gis/srtm.json', import.meta.url));
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = await response.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== '4a1ea2abf51850f78670b56d946f116a0ce7fdfa8f72e0f2a6fb62db5300e56f') {
        throw new Error('checksum mismatch');
      }
      return checked(JSON.parse(new TextDecoder().decode(bytes)), 'NASA SRTM');
    } catch (error) {
      message('SRTM unavailable (' + error.message + '). Trying Mapzen.');
    }
  }
  return checked(await loadGIS('terrain.json'), 'Mapzen DEM');
}

export async function loadLandscape(world, message, {includeBuildings = true, live = false} = {}) {
  const [terrainResult, buildingsResult] = await Promise.allSettled([
    loadElevation(world, message, live),
    includeBuildings ? loadGIS('buildings.geojson').then(data => {
      if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)
          || data.features.some(feature => feature.geometry?.type !== 'Polygon'
            || !feature.geometry.coordinates?.length
            || !feature.geometry.coordinates.every(ring => Array.isArray(ring) && ring.length >= 4
              && ring.every(point => Array.isArray(point) && point.length >= 2 && point.every(Number.isFinite))))) {
        throw new Error('Invalid building footprints');
      }
      return data;
    }) : null,
  ]);
  if (terrainResult.status === 'rejected') {
    message(`Terrain assets unavailable (${terrainResult.reason.message}). Flat map active.`);
    return null;
  }
  if (buildingsResult.status === 'rejected') {
    message(`Building footprints unavailable (${buildingsResult.reason.message}).`);
  }
  const {terrain} = terrainResult.value;
  let texture = null;
  try {
    texture = await loadImagery(terrain);
  } catch (error) {
    message(`Satellite imagery unavailable (${error.message}). Shaded terrain active.`);
  }
  return {...terrainResult.value, texture, buildings: buildingsResult.value ?? {features: []}};
}

// A hipped metal roof stays inside the mapped ring. Keep the ridge at the
// assumed total height, even where the foundation crosses sloping terrain.
export function addHouse(ring, base, roofY, height, index, tags, vertices, colors, surfaces) {
  const corners = ring.slice(0, -1).map(([x, , z]) => new THREE.Vector3(x, 0, z));
  const turns = corners.map((p, i) => {
    const a = corners[(i + 1) % 4], b = corners[(i + 2) % 4];
    return (a.x - p.x) * (b.z - a.z) - (a.z - p.z) * (b.x - a.x);
  });
  if (!turns.every(turn => turn * turns[0] > 0)) return false;
  if (turns[0] > 0) corners.reverse();
  if (corners[0].distanceTo(corners[1]) < corners[1].distanceTo(corners[2])) {
    corners.push(corners.shift());
  }
  const [a, b, c, d] = corners;
  const length = a.distanceTo(b), width = a.distanceTo(d);
  const levelsTag = Number(tags['building:levels']);
  const eave = roofY - Math.min(width * .22, height * (levelsTag ? .14 : .30), 3.2);
  const open = tags.building === 'roof' || tags.leisure === 'sports_hall';
  const school = ['school','university'].includes(tags.building);
  const civic = tags.amenity === 'townhall';
  const inset = open || school ? 0 : Math.min(.42, width * .35 / length);
  const west = a.clone().lerp(d, .5), east = b.clone().lerp(c, .5);
  const left = west.clone().lerp(east, inset).setY(roofY);
  const right = east.clone().lerp(west, inset).setY(roofY);
  const metal = ['#ae5440', '#778f95', '#537988', '#b0ada1', '#827d73', '#904640', '#598277'];
  const wall = new THREE.Color(['#e5d8b9', '#d6d5c9', '#c2d3be', '#d3b79a'][index % 4]);
  const roof = new THREE.Color(civic ? '#38647b' : school ? '#994f3b' : open ? '#548286' : metal[index % metal.length]);
  const trim = new THREE.Color('#594d40'), window = new THREE.Color('#31494e');
  const sill = new THREE.Color('#e8ddc1');
  const clay = new THREE.Color('#a27257'), baseCoat = new THREE.Color('#918e83');
  const frame = new THREE.Color('#435355'), paint = new THREE.Color('#ede7d6');
  const finish = color => color === roof ? METAL : color === wall || color === baseCoat ? CONCRETE
    : color === window ? GLASS : color === trim ? WOOD : color === clay ? BRICK : PAINT;
  const face = (color, p, q, r, s) => {
    for (const point of s ? [p,q,r,p,r,s] : [p,q,r]) {
      surfaces.push(finish(color));
      vertices.push(point.x, point.y, point.z);
      colors.push(color.r, color.g, color.b);
    }
  };
  for (const p of corners) p.y = eave;
  // Keep all supports on the footprint. The vaulted roof is an illustrative
  // treatment of mapped open halls, with three bands of translucent sheeting.
  if (open) {
    const arch = (p, q, t) => p.clone().lerp(q,t).setY(eave + (roofY-eave)*4*t*(1-t));
    const sky = new THREE.Color('#afc8c8');
    for (let i=0; i<12; i++) {
      const l=arch(a,d,i/12), r=arch(b,c,i/12), u=arch(a,d,(i+1)/12), v=arch(b,c,(i+1)/12);
      const shade = i===2 || i===9 ? sky : roof;
      face(shade,l,r,v,u);
      face(frame,u,v,r,l);
      for (const t of [0,.25,.5,.75,.995]) {
        const p=l.clone().lerp(r,t), q=u.clone().lerp(v,t);
        face(frame,p,q,q.clone().setY(q.y-.22),p.clone().setY(p.y-.22));
      }
    }
  } else {
    face(roof, a, b, right, left);
    face(inset ? roof : wall, b, c, right);
    face(roof, c, d, left, right);
    face(inset ? roof : wall, d, a, left);
    // Folded ridge flashing, fitted to the existing roof planes.
    const ridge = new THREE.Color('#687579');
    for (const [p,q] of [[a,b],[c,d]]) {
      const start = p === a ? left : right, end = p === a ? right : left;
      face(ridge,start.clone().lerp(p,.035).setY(roofY-.018),
        end.clone().lerp(q,.035).setY(roofY-.018),end.clone().setY(roofY+.04),start.clone().setY(roofY+.04));
    }
  }
  const floor = roofY - height + .16;
  if (open) {
    const deck = corners.map(p => p.clone().setY(floor));
    const court = tags.leisure === 'sports_hall' || /covered court/i.test(tags.name ?? '');
    face(court ? new THREE.Color('#547f76') : baseCoat, ...deck);
    if (court) {
      const mark = (x,z) => deck[0].clone().lerp(deck[1],x)
        .lerp(deck[3].clone().lerp(deck[2],x),z).setY(floor+.04);
      face(paint,mark(.498,.06),mark(.502,.06),mark(.502,.94),mark(.498,.94));
      for (let j=0;j<32;j++) {
        const arc = (i,r) => mark(.5+r*Math.cos(i*Math.PI/16)/length,.5+r*Math.sin(i*Math.PI/16)/width);
        face(paint,arc(j,1.75),arc(j,1.84),arc(j+1,1.84),arc(j+1,1.75));
      }
      for (const end of [.06,.77]) {
        face(clay,mark(end,.34),mark(end+.17,.34),mark(end+.17,.66),mark(end,.66));
      }
    }
    const outline = deck.map((p, i) => p.clone().lerp(deck[(i+2)%4], .06).setY(floor + .03));
    for (const [i, p] of outline.entries()) {
      const q = outline[(i+1)%4];
      face(sill, p, q, q.clone().lerp(outline[(i+3)%4], .006), p.clone().lerp(outline[(i+2)%4], .006));
    }
  }
  for (const [i, p] of corners.entries()) {
    const q = corners[(i + 1) % 4], span = p.distanceTo(q);
    const normal = new THREE.Vector3(p.z - q.z, 0, q.x - p.x).normalize();
    const point = (t, y, offset) => p.clone().lerp(q, t).setY(y).addScaledVector(normal, offset);
    const panel = (color, start, end, low, high, offset) =>
      face(color, point(start, low, offset), point(end, low, offset),
        point(end, high, offset), point(start, high, offset));
    if (open) {
      panel(baseCoat, 0, 1, base, floor, 0);
      const bays = Math.max(1, Math.round(span / 5));
      for (let j = 0; j < bays; j++) {
        const t = j / bays;
        const end = t + .4 / span;
        panel(wall, t, end, floor, eave, 0);
        panel(wall, end, t, floor, eave, -.4);
        for (const edge of [t, end]) {
          const outer = edge === t ? 0 : -.4, inner = -.4 - outer;
          face(wall, point(edge,floor,inner), point(edge,floor,outer),
            point(edge,eave,outer), point(edge,eave,inner));
        }
      }
      panel(frame, 0, 1, eave - .28, eave, .02);
      panel(sill, 0, 1, floor - .2, floor, .025);
      for (let j=0;j<bays;j++) {
        const start = j/bays;
        panel(roof,start,start+.4/span,floor,Math.min(eave-.3,floor+.84),.012);
      }
      if (i%2) {
        // Steel bracing above the two short ends.
        for (let j=0;j<10;j++) {
          const y = eave + (j%2 ? .58 : 0);
          const next = eave + (j%2 ? 0 : .58);
          face(frame,point(j/10,y,0),point((j+1)/10,next,0),
            point((j+1)/10,next+.1,0),point(j/10,y+.1,0));
        }
      }
    } else {
      panel(baseCoat, 0, 1, base, floor, 0);
      panel(wall, 0, 1, floor, eave, 0);
      const publicWing = school || civic;
      const accent = civic ? roof : school ? new THREE.Color('#487262') : index%3 ? baseCoat : clay;
      const levels = Number.isInteger(levelsTag) && levelsTag > 0 && levelsTag <= 20
        ? levelsTag : Math.max(1,Math.floor((eave-floor)/2.5));
      const storey = (eave-floor)/levels;
      const bays = Math.max(1,Math.min(14,Math.floor(span/(school ? 2.9 : 3.65))));
      // Extruded ledges, reveal shadows and posts. Bound the porch depth so
      // small buildings do not get a full-size public portico.
      function ledge(shade,start,end,y,depth,h) {
        panel(shade,start,end,y-h,y,depth);
        face(shade,point(start,y,depth),point(end,y,depth),point(end,y,0),point(start,y,0));
        face(frame,point(start,y-h,0),point(end,y-h,0),point(end,y-h,depth),point(start,y-h,depth));
        for (const t of [start,end]) {
          const x=t===start ? 0 : depth, z=depth-x;
          face(shade,point(t,y-h,x),point(t,y-h,z),point(t,y,z),point(t,y,x));
        }
      }
      const porch = publicWing && i%2===0;
      const reach = Math.min(width*.12, civic ? 1.35 : .96);
      if (porch) {
        ledge(baseCoat,0,1,floor,reach,floor-base);
        ledge(sill,0,1,floor+.015,reach+.035,.12);
        for (let k=0;k<=bays;k++) {
          const t = .02 + .96*k/bays, r = Math.min(.018,.14/span);
          ledge(paint,t-r,t+r,eave-.19,reach-.08,eave-.19-floor);
          ledge(accent,t-r*1.18,t+r*1.18,floor+.57,reach,.57);
        }
        ledge(accent,0,1,eave-.08,reach+.14,.29);
        if (civic) {
          const cap = point(.5,eave+.48,reach+.18);
          face(roof,point(.25,eave-.08,reach+.18),point(.75,eave-.08,reach+.18),cap);
          for (const t of [.25,.75]) {
            const near = t < .5 ? t : .5, far = t < .5 ? .5 : t;
            const edge = (u,d) => point(u,u === .5 ? eave+.49 : eave-.07,d);
            face(roof,edge(near,reach+.2),edge(far,reach+.2),edge(far,0),edge(near,0));
          }
          ledge(paint,.23,.77,eave-.06,reach+.22,.14);
        } else {
          // Open ventilation strips above the school veranda.
          for (let k=0;k<bays;k++) for (let j=0;j<3;j++) {
            const y = eave-.54-j*.09;
            panel(frame,(k+.14)/bays,(k+.86)/bays,y,y+.048,.05);
          }
        }
      }
      for (let level=0;level<levels;level++) {
        const bottom = floor + level*storey;
        panel(accent,0,1,bottom,bottom+.36,.023);
        const top = bottom+Math.min(2.64,storey*.81);
        for (let j=0;j<bays;j++) {
          const door = !level && !(i%2) && (j===Math.floor(bays/2) || (school && j%4===0));
          const t=(j+.5)/bays;
          const r=Math.min((door ? .66 : school ? 1.15 : .9)/span,.37/bays);
          const start=t-r, end=t+r, low=door ? bottom : bottom+Math.min(.94,storey*.35);
          panel(frame,start-.06/span,end+.06/span,low-.04,top+.05,.04);
          panel(door ? trim : window,start,end,low,top,.06);
          panel(paint,t-.03/span,t+.03/span,low,top,.07);
          panel(frame,start,end,top-.35,top-.29,.074);
          if (!door) {
            ledge(sill,start-.06/span,end+.06/span,low,.16,.11);
            if (school) for (let k=1;k<5;k++) {
              const y = low+(top-.35-low)*k/5;
              panel(frame,start,end,y,y+.033,.082);
            }
          } else {
            panel(sill,t+.09/span,t+.15/span,bottom+.84,bottom+1.15,.08);
          }
          if (!porch) ledge(accent,start-.08/span,end+.08/span,top+.16,.38,.1);
        }
      }
    }
    panel(trim, 0, 1, eave - .26, eave, .035);
    // Narrow standing seams follow the fall of the two long roof faces.
    if (!open && i % 2 === 0) {
      const ridge = i === 0 ? left : right, far = i === 0 ? right : left;
      const seam = roof.clone().multiplyScalar(.65);
      const count = Math.min(20, Math.ceil(length / 1.15));
      for (let j = 1; j < count; j++) {
        const t = j / count;
        if (t <= inset || t >= 1 - inset) continue;
        const u = (t - inset) / (1 - 2 * inset);
        face(seam, point(t, eave + .025, 0), point(t + .06 / span, eave + .025, 0),
          ridge.clone().lerp(far, u + .06 / ridge.distanceTo(far)).setY(roofY + .025),
          ridge.clone().lerp(far, u).setY(roofY + .025));
      }
    }
  }
  return true;
}

// Small baked contact patches work beyond the town shadow camera, too.
// Drape each patch on the DEM triangles so none hover on a grade.
export function groundShadows(grid, footprints, trees) {
  const positions = [], uv = [];
  function patch(x, z, radiusX, radiusZ, strength) {
    const corners = [[x-radiusX,z-radiusZ], [x+radiusX,z-radiusZ],
      [x+radiusX,z+radiusZ], [x-radiusX,z+radiusZ]];
    for (const [px, py, pz] of drapePolygon(corners, grid, .04)) {
      positions.push(px, py, pz);
      uv.push((px-x) / radiusX, (pz-z) / radiusZ, strength);
    }
  }
  for (const ring of footprints) {
    const box = new THREE.Box3().setFromArray(ring.flat());
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    patch(center.x + 1.5, center.z + 2, size.x * .65 + 3, size.z * .65 + 3, .64);
  }
  for (const [x, , z, height] of trees) {
    patch(x + height * .31, z + height * .39, height * .57, height * .66, .52);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('shade', new THREE.Float32BufferAttribute(uv, 3));
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 shade;
      varying vec3 patchCoord;
      void main() {
        patchCoord = shade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec3 patchCoord;
      void main() {
        float alpha = patchCoord.z * (1. - smoothstep(.23, 1., dot(patchCoord.xy, patchCoord.xy)));
        gl_FragColor = vec4(.045, .079, .066, alpha);
      }`,
  }));
}

// Use the same small, irregular crown for all broadleaf instances. Darken
// the lower branches without a separate canopy shadow pass.
function broadleaf() {
  const shape = new THREE.IcosahedronGeometry(1, 1);
  const points = shape.getAttribute('position');
  const colors = [];
  for (let i=0; i<points.count; i++) {
    const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
    const noise = Math.sin(x*14 + z*7 + y*12) * Math.cos(y*8 - x*12);
    const r = 1 + .18*noise;
    points.setXYZ(i,x*r,y*r,z*r);
    const gain = .83 + .31*y + .16*noise;
    colors.push(gain, gain, gain*.94);
  }
  shape.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return shape;
}

// Low-poly coconut-style fronds, shared across the entire landscape.
function palmCrown() {
  const vertices = [];
  for (let i = 0; i < 11; i++) {
    const angle = i * 2.4, x = Math.sin(angle), z = Math.cos(angle);
    const leaf = (reach, height, width) => [x*reach - z*width, height, z*reach + x*width];
    const rise = i % 3 * .06;
    const root = leaf(0, 0, 0), tip = leaf(.42 - rise, rise * 1.9 - .14, 0);
    const mid = leaf(.19, .12 + rise, 0);
    for (const side of [-1, 1]) {
      const edge = leaf(.19, .07 + rise, side * .068);
      vertices.push(...root, ...mid, ...edge, ...mid, ...tip, ...edge);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildVegetation(grid, texture, points, edges, footprints, sample, town, rural = false) {
  const raster = document.createElement('canvas');
  raster.width = raster.height = 384;
  const context = raster.getContext('2d', {willReadFrequently: true});
  // The vegetation guide uses the same image crop as the terrain material.
  // Canvas starts in the northwest, whereas texture UVs start in the southwest.
  const {image, offset, repeat} = texture;
  context.drawImage(image, offset.x * image.width, (1 - offset.y - repeat.y) * image.height,
    repeat.x * image.width, repeat.y * image.height, 0, 0, raster.width, raster.height);
  const {data} = context.getImageData(0, 0, raster.width, raster.height);
  const width = grid.dx * (grid.width - 1), depth = grid.dz * (grid.height - 1);

  // Screen out the mapped roads and footprint envelopes with a small buffer.
  const spacing = rural ? 14 : 20, stride = Math.ceil(width / spacing) + 2;
  const blocked = new Set();
  const reserve = (minX, minZ, maxX, maxZ, margin) => {
    const column = x => Math.floor((x - grid.x) / spacing);
    const row = z => Math.floor((z - grid.z) / spacing);
    for (let z = row(minZ - margin); z <= row(maxZ + margin); z++) {
      for (let x = column(minX - margin); x <= column(maxX + margin); x++) blocked.add(z * stride + x);
    }
  };
  for (const [a, b] of edges) {
    const [x, , z] = points[a], [endX, , endZ] = points[b];
    const steps = Math.ceil(Math.hypot(endX - x, endZ - z) / (rural ? 8 : spacing));
    for (let step = 0; step <= steps; step++) {
      const t = step / Math.max(1, steps), px = x + (endX - x) * t, pz = z + (endZ - z) * t;
      reserve(px, pz, px, pz, rural ? 20 : 19);
    }
  }
  for (const ring of footprints) {
    const x = ring.map(point => point[0]), z = ring.map(point => point[2]);
    reserve(Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z), 10);
  }

  let seed = 2713;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sites = [];
  const planted = new Set();
  // Sentinel colour guides scenery only. It cannot locate individual trees.
  const addTree = (u, v, heightScale) => {
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return;
    const i = 4 * (Math.floor(v * raster.height) * raster.width + Math.floor(u * raster.width));
    const [red, green, blue] = data.subarray(i, i + 3);
    if (green < red + 6 || green < blue + 12 || red < blue || green < 31) return;
    const x = u * width, z = v * depth;
    const cell = Math.floor(z / spacing) * stride + Math.floor(x / spacing);
    if (blocked.has(cell) || planted.has(cell)) return;
    const y = sample(grid.x + x, grid.z + z);
    if (y < 4) return;
    planted.add(cell);
    sites.push([grid.x + x, y, grid.z + z, (7 + random() * 9) * heightScale, random()]);
  };
  for (let row = 0; row < 49; row++) for (let column = 0; column < 52; column++) {
    addTree((column + random()) / 52, (row + random()) / 49, 1);
  }
  // Add closer scenery along green verges without occupying a mapped road or building.
  for (const [a, b] of edges) {
    if (sites.length >= 2100) break;
    const [x, , z] = points[a], [endX, , endZ] = points[b];
    const inTown = town && Math.hypot(x - town.x, z - town.z) < 800;
    if (random() > (inTown ? 0.42 : 0.14)) continue;
    const dx = endX - x, dz = endZ - z;
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const side = random() < 0.5 ? -1 : 1;
    const offset = side * (32 + 28 * random()) / length;
    addTree((x + dx / 2 - dz * offset - grid.x) / width,
      (z + dz / 2 + dx * offset - grid.z) / depth, 0.8);
  }

  // Small irregular groups on green slopes use the same exclusion grid.
  if (rural) {
    for (const [x, , z] of sites.slice().reverse()) {
      if (sites.length >= 2450) break;
      addTree((x - grid.x + random() * 40 - 20) / width,
        (z - grid.z + random() * 40 - 20) / depth, .8);
    }
  }
  const palms = rural ? new THREE.InstancedMesh(palmCrown(),
    new THREE.MeshLambertMaterial({side: THREE.DoubleSide}), sites.length) : null;
  let palmCount = 0, crownCount = 0;
  const canopy = new THREE.InstancedMesh(rural ? broadleaf() : new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({vertexColors:rural}), sites.length);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.62, 1, 5),
    new THREE.MeshLambertMaterial({color: '#64503a'}), sites.length);
  const instance = new THREE.Object3D();
  const colors = ['#385c32', '#436a3e', '#507243', '#2d553b'].map(color => new THREE.Color(color));
  sites.forEach(([x, y, z, height, variant], i) => {
    instance.rotation.y = variant * Math.PI * 2;
    const palm = palms && variant < .34;
    const trunkHeight = height * (palm ? .85 : .58);
    // Seat the trunk below the downhill edge of its base on sloped terrain.
    const rootDepth = rural ? .65 : 0;
    instance.position.set(x, y + (trunkHeight - rootDepth) / 2, z);
    instance.scale.set(palm ? .51 : 1, trunkHeight + rootDepth, palm ? .51 : 1);
    instance.updateMatrix();
    trunk.setMatrixAt(i, instance.matrix);
    if (palm) {
      instance.position.y = y + trunkHeight;
      instance.scale.setScalar(height);
      instance.updateMatrix();
      palms.setMatrixAt(palmCount, instance.matrix);
      palms.setColorAt(palmCount++, colors[i % colors.length]);
      return;
    }
    instance.position.y = y + height * 0.69;
    instance.scale.set(height * 0.35, height * 0.4, height * 0.35);
    instance.updateMatrix();
    canopy.setMatrixAt(crownCount, instance.matrix);
    canopy.setColorAt(crownCount++, colors[Math.floor(variant * colors.length)]);
  });
  canopy.name = 'Illustrative tree canopy';
  trunk.name = 'Illustrative tree trunks';
  const meshes = [canopy, trunk];
  if (palms) {
    canopy.count = crownCount;
    palms.count = palmCount;
    meshes.push(palms);
    for (const mesh of meshes) mesh.castShadow = true;
  }
  return {meshes, count: sites.length, sites};
}

// Subtle, neutral grain under magnification. Hardware mipmaps average it out
// at map scales. This never changes terrain heights, land cover or route geometry.
function addSurfaceGrain(meshes, finishes) {
  const pixels = new Uint8Array(256 * 256);
  let seed = 13;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const grain = new THREE.DataTexture(pixels, 256, 256, THREE.RedFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  for (const mesh of meshes) {
    const pavement = mesh.geometry.hasAttribute('roadEnds');
    if (pavement) {
      const old = mesh.material;
      mesh.geometry.computeVertexNormals();
      mesh.material = new THREE.MeshStandardMaterial({
        color:old.color, side:old.side, polygonOffset:true, polygonOffsetFactor:old.polygonOffsetFactor,
        polygonOffsetUnits:old.polygonOffsetUnits, roughness:.9,
      });
      mesh.material.defines = {...mesh.material.defines, USE_ROAD_GRAIN:1, USE_ROAD_ENDS:1};
      mesh.receiveShadow = true;
      old.dispose();
    }
    mesh.material.onBeforeCompile = shader => {
      shader.uniforms.surfaceGrain = {value: grain};
      shader.uniforms.grass = {value: finishes.ground};
      if (pavement) {
        shader.uniforms.asphalt = {value: finishes.asphalt};
        shader.uniforms.worn = {value: finishes.worn};
        shader.uniforms.packed = {value: finishes.arm};
      }
      shader.vertexShader = `
        varying vec2 ground, edge;
        #ifdef USE_ROAD_ENDS
          attribute vec2 roadEnds;
          varying vec2 ends;
        #endif
      ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        ground = position.xz; edge = uv;
        #ifdef USE_ROAD_ENDS
          ends = roadEnds;
        #endif
      `);
      shader.fragmentShader = 'uniform sampler2D surfaceGrain, asphalt, worn, packed, grass; varying vec2 ground, edge, ends;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          float roadRoughness = .9;
          float fine = texture2D(surfaceGrain, ground / 48.).r - .5;
          float broad = texture2D(surfaceGrain, ground / 390.).r - .5;
          float grit = texture2D(surfaceGrain, ground / 9.).r - .5;
          #ifdef USE_ROAD_GRAIN
            // Shoulder UVs run from the pavement to the terrain. Pavement UVs
            // measure signed distance from the mapped centreline in half-widths.
            if (edge.y == 0.) {
              diffuseColor.rgb *= (1.02 - .39 * edge.x) * (1. + .55 * fine + .41 * grit + .34 * broad);
            } else {
              float margin = (1. - abs(edge.x)) * edge.y + .36 * fine + .18 * grit;
              float wear = smoothstep(.015, .17, abs(abs(edge.x) - .53));
              #ifdef USE_ROAD_ENDS
                // No verge or wheel tracks across the middle of a junction.
                float join = 1. - smoothstep(0., 4., min(ends.x, ends.y));
                float closeView = 1. - smoothstep(.25, .45, diffuseColor.r);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.137,.143,.135), join * closeView);
                // World-space coordinates keep the aggregate continuous through bends.
                // Blend two pitches to avoid a repeating line of identical cracks.
                vec3 stone = texture2D(worn,ground / 3. + broad*.18).rgb;
                vec3 aggregate = texture2D(asphalt, mat2(.6,-.8,.8,.6)*ground/1.65).rgb;
                stone = mix(max(stone,vec3(.23))*1.36,max(aggregate,vec3(.32)),.5);
                vec3 arm = texture2D(packed,ground / 3.).rgb;
                roadRoughness = clamp(arm.g,.52,1.);
                float strength = closeView * (1. - smoothstep(85.,340.,length(vViewPosition)));
                diffuseColor.rgb *= mix(vec3(1.),clamp(stone*stone*3.6*(.68+.42*arm.r),.24,1.65),strength);
                margin += join;
                wear = mix(wear, .65, join);
              #endif
              diffuseColor.rgb *= .91 + .11 * wear + .31 * fine + .2 * grit + .28 * broad;
              diffuseColor.rgb = mix(vec3(.23,.198,.14), diffuseColor.rgb, smoothstep(.0,.65,margin));
            }
          #else
            // Keep the georeferenced imagery visible. Fade out local grass detail at distance.
            vec3 turf = texture2D(grass,ground / 5. + broad*.35).rgb;
            vec3 cover = texture2D(grass,mat2(.8,-.6,.6,.8)*ground / 8.).rgb;
            float nearGround = 1. - smoothstep(45.,180.,1. / gl_FragCoord.w);
            diffuseColor.rgb *= mix(vec3(1.),clamp((turf + cover)*1.16,.42,1.65),nearGround);
            // Compress hot spots in the aerial mosaic at street level.
            diffuseColor.rgb /= 1. + nearGround * diffuseColor.rgb * .96;
            diffuseColor.rgb *= 1. + .44 * fine + .28 * broad + .26 * grit;
          #endif`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = roadRoughness;
        `);
    };
  }
}

// Live playback only. Light the source grid in metres without changing a vertex or UV.
export function lightLandscape(view) {
  const {scene, sun, grid, terrainMesh, span, center} = view;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: `
        varying vec3 ray;
        void main() {
          ray = position;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        }`,
      fragmentShader: `
        varying vec3 ray;
        void main() {
          vec3 d = normalize(ray);
          float t = smoothstep(0., 0.34, d.y);
          vec3 sky = mix(vec3(.539,.716,.753), vec3(.078,.32,.59), pow(t,.48));
          float glow = pow(max(0.,dot(d,normalize(vec3(-.65,.28,-.7)))),9.);
          sky += vec3(.48,.29,.10)*glow*smoothstep(0.,.17,d.y);
          gl_FragColor = vec4(sky,1.);
          #include <colorspace_fragment>
        }`,
    }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  scene.fog = new THREE.Fog('#c2dce1', 1000, 20000);
  scene.children.find(light => light.isHemisphereLight).intensity = 1.68;
  sun.color.set('#fff1db');
  sun.intensity = 2.83;
  sun.position.copy(sun.target.position).add(new THREE.Vector3(-740, 825, -930));
  if (!grid) return;
  view.scenery.add(groundShadows(grid, view.buildingFootprints ?? [], view.treeSites ?? []));
  for (const road of view.roadLayer.children) road.material.defines = {USE_ROAD_GRAIN: 1};
  addSurfaceGrain([terrainMesh, ...view.roadLayer.children], view.finishes);

  // Ambient shading from nearby ridges, baked once. No displacement or synthetic hills.
  const {width, height, heights} = grid;
  const shade = terrainMesh.geometry.getAttribute('color');
  const mapped = Boolean(view.context.texture);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const i = row * width + col, h = heights[i];
    let shelter = 0;
    for (const [u, v] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      let horizon = 0;
      for (const step of [1, 3, 7, 15]) {
        const x = col + u * step, z = row + v * step;
        if (x < 0 || x >= width || z < 0 || z >= height) continue;
        horizon = Math.max(horizon, (heights[z * width + x] - h) / (step * (u ? grid.dx : grid.dz)));
      }
      shelter += Math.atan(horizon);
    }
    const gain = Math.max(.48, 1 - shelter * .26);
    if (mapped) shade.setXYZ(i, gain * 1.22, gain * 1.28, gain * 1.22);
    else shade.setXYZ(i, gain * shade.getX(i), gain * shade.getY(i), gain * shade.getZ(i));
  }
  terrainMesh.material.vertexColors = true;
  terrainMesh.material.needsUpdate = true;

  // A dark, gridded survey base marks the extent of the available raster.
  const base = new THREE.Mesh(new THREE.PlaneGeometry(span * 12, span * 12),
    new THREE.MeshBasicMaterial({color: '#123446'}));
  base.rotation.x = -Math.PI / 2;
  base.position.set(center.x, -46, center.z);
  const lines = new THREE.GridHelper(40000, 80, '#598898', '#598898');
  lines.material.transparent = true;
  lines.material.opacity = .22;
  lines.position.copy(base.position);
  lines.position.y += 1;
  scene.add(base, lines);
  const edge = [], colors = [];
  const positions = terrainMesh.geometry.getAttribute('position');
  const rim = [];
  for (let x = 0; x < width; x++) rim.push(x);
  for (let z = 1; z < height; z++) rim.push(z * width + width - 1);
  for (let x = width - 2; x >= 0; x--) rim.push((height - 1) * width + x);
  for (let z = height - 2; z >= 0; z--) rim.push(z * width);
  for (const [i, a] of rim.entries()) {
    const b = rim[(i + 1) % rim.length];
    for (const [id, top] of [[a,1],[a,0],[b,1],[a,0],[b,0],[b,1]]) {
      edge.push(positions.getX(id), top ? heights[id] : -47, positions.getZ(id));
      colors.push(...(top ? [.062,.124,.125] : [.009,.029,.05]));
    }
  }
  const sides = new THREE.BufferGeometry();
  sides.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
  sides.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainMesh.add(new THREE.Mesh(sides, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide})));
}
