import * as THREE from 'three';
import {vehicleCategory} from './local-models.js';
import {finishMesh, PAINT, CONCRETE, METAL, GLASS, WOOD, BRICK, CHROME} from './materials.js';

export function paintedMesh(parts, finishes) {
  const positions = [], colors = [], normals = [], surfaces = [];
  for (const [shape, shade, surface = PAINT] of parts) {
    const triangles = shape.index ? shape.toNonIndexed() : shape;
    const vertices = triangles.getAttribute('position');
    const normal = triangles.getAttribute('normal');
    const color = new THREE.Color(shade);
    for (let i = 0; i < vertices.count; i++) {
      positions.push(vertices.getX(i), vertices.getY(i), vertices.getZ(i));
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      surfaces.push(surface);
      colors.push(color.r, color.g, color.b);
    }
    if (triangles !== shape) triangles.dispose();
    shape.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (finishes) return finishMesh(geometry, finishes, surfaces);
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
}

export const box = (color, width, height, length, x, y, z, surface) =>
  [new THREE.BoxGeometry(width, height, length).translate(x, y, z), color, surface];

export function makeVehicle(type, color, finishes, fleetWheels = new Map(), models) {
  const model = new THREE.Group();
  const trim = '#232d36', glass = '#203947', silver = '#cbd5db', tire = '#15191b';
  // Keep the badge hue, with less saturated enamel under direct sunlight.
  color = new THREE.Color(color).lerp(new THREE.Color('#657477'),.23).multiplyScalar(.88);
  const category = vehicleCategory(type);
  const bike = category === 'bike', truck = category === 'truck';
  // Four modelling units per metre. Keep the pose pivot midway between axles.
  const axle = truck ? 8 : bike ? 2.94 : 5.55;
  const track = truck ? 4.22 : bike ? 0 : 3.27;
  const radius = truck ? 2.05 : bike ? 1.27 : 1.41;
  if (models?.[category]) {
    const display = new THREE.Group();
    model.add(display);
    const mesh = models[category].clone();
    mesh.castShadow = false; // The landscape shadow map is cached between camera moves.
    mesh.scale.setScalar(4);
    mesh.material = mesh.material.clone();
    mesh.material.color.lerp(color, .13);
    display.add(mesh);
    if (truck) {
      // The source cab has a blank front panel. Fit a grille, inset lamps
      // and reflective side strips in metres, shared with the rest of the fleet.
      const trim = fleetWheels.get('truckTrim') ?? truckTrim(finishes);
      fleetWheels.set('truckTrim', trim);
      mesh.add(trim.clone());
    }
    if (bike) display.add(rider(finishes, color));
    // The supplied wheels are baked into the body and have no animation rig.
    model.userData = {display, wheelCount:bike ? 2 : 4, axle, track:track || .32, radius,
      badgeHeight:truck ? 14 : bike ? 8.5 : 6.6, source:mesh.name};
    addContactShadow(display, track, axle);
    return model;
  }
  const body = [];
  const finish = shade => shade === glass ? GLASS : shade === silver ? CHROME : PAINT;
  const part = (shade,...args) => body.push(box(shade,...args,finish(shade)));
  // Loft chamfered horizontal sections [height, half-width, rear, nose, corner].
  // The rake of each window and the taper of the body follow these profiles.
  function shell(shade, ...sections) {
    const points = [], index = [];
    for (const [y,w,rear,nose,r] of sections) {
      const k = points.length / 3;
      for (const [x,z] of [[-w+r,rear],[-w,rear+r],[-w,nose-r],[-w+r,nose],
        [w-r,nose],[w,nose-r],[w,rear+r],[w-r,rear]]) points.push(x,y,z);
      if (k) for (let i=0;i<8;i++) {
        const a=k+i, b=k+(i+1)%8;
        index.push(a-8,b-8,b,a-8,b,a);
      }
    }
    const last = points.length/3-8;
    for (let j=1;j<7;j++) index.push(0,j+1,j,last,last+j,last+j+1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setIndex(index);
    const faces = g.toNonIndexed();
    faces.computeVertexNormals();
    body.push([faces,shade,finish(shade)]);
  }
  function sloped(shade, w, h, l, x, y, z, pitch) {
    body.push([new THREE.BoxGeometry(w, h, l).rotateX(pitch).translate(x,y,z), shade]);
  }
  if (truck) {
    part(trim, 8.3, 1.4, 25.8, 0, 3.6, 0);
    shell('#d6d9d5',[4.4,4.92,-13,3.7,.16],[12.86,4.92,-13,3.7,.16],[13,4.78,-12.9,3.6,.14]);
    part(color, 9.9,.61,16.8,0,6.3,-4.65);
    part(trim, 9.94,.12,16.84,0,5.84,-4.65);
    part(trim,9.97,.35,16.87,0,4.5,-4.65);
    shell(color,[3.62,4.24,4.15,12.37,.55],[4.44,4.7,4.15,12.72,.6],
      [7.38,4.73,4.15,12.61,.53],[7.61,4.61,4.15,12.42,.48]);
    shell(glass,[7.56,4.61,4.2,12.43,.48],[10.4,4.32,4.2,11.83,.51]);
    shell(color,[10.36,4.4,4.12,11.94,.52],[10.88,4.32,4.16,11.81,.65],
      [11.1,4,4.35,11.56,.65]);
    shell('#e5e4db',[11.06,3.85,4.42,10.97,.65],[12.56,3.65,4.48,6.15,.57]);
    part(trim,8.9,.18,.65,0,10.46,11.92);
    part(color,9.19,2.9,1.26,0,8.94,4.88);
    part(trim,6.1,1.65,.22,0,5.7,12.62);
    for (const y of [5.12,5.65,6.18]) part(silver,5.72,.12,.28,0,y,12.69);
    part(trim,8.9,.8,.24,0,3.57,12.52);
    part('#f2eee3',1.98,.54,.18,0,4.05,13.06);
    part(trim,7.9,.09,.17,0,7.68,12.46);
    for (const side of [-1,1]) {
      body.push([new THREE.BoxGeometry(2.6,.08,.09).rotateZ(.13).translate(2*side,7.92,12.41),trim]);
      part(silver,.13,.32,1.1,side*4.76,6.95,6.18);
      sloped(color,.36,3,.37,4.26*side,8.99,11.86,-.2);
      part(trim,.15,.13,6.4,4.73*side,7.33,8.14);
      part(trim,.27,3.07,.16,4.44*side,8.93,6.23);
      part(silver,.12,1.28,.4,5.46*side,9.04,10.88);
      part(trim,.21,.23,6.2,5*side,4.54,8);
      part(silver,.33,.25,6,4.53*side,2.31,-.24);
      part(silver,.33,.25,6,4.53*side,3.29,-.24);
      part(trim,.4,2.2,.25,4.16*side,3,1.9);
      part(trim,.4,2.2,.25,4.16*side,3,-2.24);
      part('#b12621',.2,.28,1,4.99*side,4.87,-12.12);
      for (let z=-10;z<4;z+=4) part('#ffe5a4',.16,.23,1.23,side*5,4.87,z);
      for (let y=5.7;y<13;y+=2.9) part(silver,.62,.25,.16,side*4.42,y,-13.1);
    }
    part(silver, 9.9, 1, .66, 0, 3.9, 12.67);
    part(trim, 9.95, .93, .64, 0, 3.8, -13);
    part(trim,.12,8.72,.1,0,8.56,-13.12);
    for (const s of [-1,1]) {
      part(silver,.15,7.9,.2,s*2.3,8.6,-13.14);
      part(trim,.55,1.7,.75,s*5.18,9,11);
      part(trim,1.2,.18,.22,s*4.93,8.6,11);
      for (let z = -12; z < 4; z += 2) part(silver,.12,5.6,.14,s*5,9.8,z);
      part(trim,1.74,1.2,.31,s*3.78,5.25,12.63);
      part('#fffcda',1.21,.77,.16,s*3.64,5.25,12.78);
      part('#ed9b36',.28,.78,.17,s*4.42,5.25,12.77);
      part(trim,.26,.54,2.58,4.69*s,2.83,5.51);
      part(silver,.72,.18,2.56,4.48*s,2.62,5.51);
      part('#ff4436',1.75,.8,.22,s*3.8,4.65,-13.15);
      part(silver, .34, .45, 16.7, s*4.89, 12.93, -4.65);
    }
  } else if (!bike) {
    part(trim, 6.8, 1, 17, 0, 1.72, 0);
    shell(color,[1.48,3.32,-8.59,8.6,.54],[2.28,3.68,-8.92,8.94,.63],
      [3.22,3.69,-8.86,8.87,.64],[3.84,3.46,-8.6,7.84,.6],[4.06,3.34,-6.25,5.93,.51]);
    shell(glass,[4.03,3.34,-6.27,5.98,.4],[5.91,2.98,-3.52,2.68,.45]);
    shell(color,[5.89,3.06,-3.62,2.8,.49],[6.14,2.77,-3.19,2.28,.55]);
    part(trim,6.13,.45,.15,0,1.95,8.89);
    part(silver,5.95,.08,.16,0,2.19,8.92);
    part(trim,6.35,1.94,.31,0,4.99,-.51);
    for (const s of [-1,1]) {
      for (const z of [-3.62,.05]) part(silver,.13,.11,.71,3.66*s,3.44,z);
      part(trim,.16,.23,15.1,3.53*s,1.76,0);
      part(silver,.18,.11,11.64,3.32*s,4.05,-.14);
      part(trim,.14,1.89,.048,3.64*s,2.88,-.51);
      part('#fafae8',1.54,.45,.17,2.32*s,3.09,8.86);
      part('#b71919',1.63,.56,.16,2.41*s,3.13,-8.9);
      part('#ffeed0',1.34,.11,.18,2.37*s,3.22,-8.92);
      part(color,.85,.46,.59,3.6*s,4.31,3.63);
      sloped(color,.29,.23,3.94,s*3.12,4.99,4.35,.51);
      sloped(color,.38,.23,3.41,s*3.12,4.98,-4.93,-.6);
    }
    part(trim,3.06,.71,.16,0,2.64,8.97);
    part('#ece9de',1.74,.41,.11,0,1.93,9.04);
    for (const s of [-1,1]) {
      part(trim, .84,.37,.11,2.39*s,1.94,8.98);
      part('#f2edda',.52,.18,.1,2.39*s,1.94,9.05);
      for (const z of [-axle, axle]) {
        const arch = new THREE.TorusGeometry(radius + .15, .105, 5, 14, Math.PI)
          .rotateY(Math.PI / 2).translate(3.68*s,radius,z);
        body.push([arch,trim]);
      }
    }
    part(silver,2,.5,.18,0,2.59,-8.98);
  } else {
    // Two wheels, fork, seat, rear cargo case and a helmeted rider.
    part(trim,1.4,1.5,3.82,0,2.04,0);
    const oval = (shade,x,y,z,w,h,l,pitch=0) =>
      body.push([new THREE.SphereGeometry(1,16,12).scale(w,h,l).rotateX(pitch).translate(x,y,z),shade,finish(shade)]);
    oval(color,0,3,.76,1,.78,1.32);
    for (const s of [-1,1]) {
      oval(silver,.72*s,1.94,-.12,.21,.58,.6);
      oval(trim,1.11*s,1.21,.07,.35,.25,.68);
      oval(trim,1.15*s,2.93,.13,.37,.45,1.21,.39);
      oval(tire,1.6*s,4.4,1.93,.24,.25,.33);
      oval(glass,1.71*s,5.09,2.1,.36,.23,.12);
      sloped(silver,.09,.72,.09,1.61*s,4.74,2,-.22);
    }
    sloped(silver,.41,.44,2.5,1.01,1.41,-1.94,.19);
    oval(color,0,2.57,2.87,.46,.16,.97);
    oval('#fff7c5',0,3.51,2.79,.59,.54,.3);
    part(tire,1.93,.48,3.26,0,3.12,-1.17);
    part(color,2.84,1.96,2.06,0,4.05,-2.84);
    part(trim,2.96,.28,2.17,0,5,-2.84);
    part(silver,.49,.35,.12,0,4.76,-3.92);
    for (const s of [-1,1]) {
      part('#eee9dc',.06,.23,1.79,s*1.43,4.47,-2.84);
      oval('#ed9b36',s*.86,3.52,2.59,.19,.14,.22);
      oval(trim,s*.84,4.32,-.36,.22,1.08,.51,.23);
    }
    part('#ff434e',1.6,.32,.24,0,3.4,-3.95);
    part(silver,3.4,.24,.3,0,4.4,1.94);
    oval(color,0,4.6,-.29,1.18,1.61,.89,.23);
    oval('#d8e769',0,4.77,-.29,1.204,.27,.92,.23);
    oval('#f2f4ec',0,6.84,.15,1.02,1.09,1.07);
    oval(glass,0,6.84,.6,.99,.54,.8);
    for (const s of [-1,1]) {
      sloped(silver,.23,3.47,.25,s*.59,2.81,2.58,-.24);
      part(trim,.28,.3,3.02,s*.59,1.42,-1.72);
      sloped(trim,.58,2.64,.58,s*1.06,2.52,.36,.35);
      oval(trim,s*1.08,4.95,.49,.34,.34,.88,.75);
      oval(trim,s*1.33,4.46,1.35,.28,.29,.75,.05);
    }
  }
  // The outer group is always the true playback pose. Only this inner
  // presentation group can be displaced when multiple vehicles coincide.
  const display = new THREE.Group();
  model.add(display);
  display.add(paintedMesh(body, finishes));
  const wheels = [];
  // Instances share the tread, rim and hub. Only their transforms change on playback.
  function wheelMesh() {
    const width = truck ? 1.68 : bike ? .67 : 1.3;
    const cylinder = (r,w) => new THREE.CylinderGeometry(r,r,w,r < radius*.2 ? 8 : 24).rotateZ(Math.PI/2);
    const ring = (r,t) => new THREE.TorusGeometry(r,t,7,24).rotateY(Math.PI/2);
    const parts = [[ring(radius*.8,radius*.2),tire],
      [cylinder(radius*.54,width*.8),trim],[cylinder(radius*.26,width*.96),silver,CHROME]];
    if (!bike) parts.push([cylinder(radius*.92,width*.86),tire]);
    for (const side of bike ? [-1,1] : [1]) {
      const face = side*width*.45;
      parts.push([ring(radius*.61,radius*.058).translate(face,0,0),silver,CHROME],
        [cylinder(radius*.51,.05).translate(face,0,0),'#495562']);
      for (let n=0;n<6;n++) {
        const angle = n*Math.PI/3;
        // Each spoke spans the diameter. Avoid drawing its opposite twice.
        if (n < 3) parts.push([new THREE.BoxGeometry(.09,radius*1.16,radius*(bike ? .037 : .11))
          .rotateX(angle).translate(face*1.03,0,0),silver,CHROME]);
        parts.push([cylinder(radius*.055,.12)
          .translate(face*1.1,Math.cos(angle)*radius*.19,Math.sin(angle)*radius*.19),trim]);
      }
    }
    return paintedMesh(parts, finishes);
  }
  // Independent wheel matrices per vehicle, shared buffers within this fleet.
  const tireMesh = fleetWheels.get(type) ?? wheelMesh();
  fleetWheels.set(type, tireMesh);
  const assembly = new THREE.InstancedMesh(tireMesh.geometry, tireMesh.material, bike ? 2 : 4);
  assembly.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  display.add(assembly);
  for (const z of [-axle, axle]) for (const x of bike ? [0] : [-track, track]) {
    const wheel = new THREE.Object3D();
    if (x < 0) wheel.rotation.z = Math.PI;
    wheel.position.set(x,radius,z);
    wheels.push(wheel);
  }
  function roll(distance) {
    wheels.forEach((wheel, i) => {
      wheel.rotation.x = (wheel.rotation.x + distance / model.userData.radius) % (Math.PI * 2);
      wheel.updateMatrix();
      assembly.setMatrixAt(i,wheel.matrix);
    });
    assembly.instanceMatrix.needsUpdate = true;
  }
  model.userData = {display, wheels, wheelCount:wheels.length, roll, radius, axle, track: track || .32, badgeHeight: truck ? 14 : 9};
  roll(0);
  addContactShadow(display, track, axle);
  return model;
}

function truckTrim(finishes) {
  const parts = [];
  const add = (...args) => parts.push(box(...args));
  const dark = '#202a30', chrome = '#b4bec2';
  add(dark,1.18,.46,.11,0,1.08,2.92);
  for (const y of [.9,1.01,1.12,1.23]) add(chrome,1.12,.029,.025,0,y,2.98,CHROME);
  add('#dae0d9',.43,.13,.04,0,.63,2.96);
  for (const s of [-1,1]) {
    add(dark,.4,.26,.11,s*.81,.96,2.89);
    add('#f9efd0',.25,.19,.025,s*.77,.96,2.95);
    add('#e89239',.07,.19,.025,s*.95,.96,2.95);
    add(chrome,.06,.12,4.39,s*1.214,1.08,-1.34,CHROME);
    for (let i=0;i<8;i++) add('#b94831',.012,.069,.24,s*1.25,1.08,.55-i*.54);
  }
  return paintedMesh(parts,finishes);
}

// The imported bike has a seat but no operator. Fit the helmet and safety
// vest to the saddle and join the hands and boots to the controls.
function rider(finishes, color) {
  const parts = [];
  const dark = '#26313b';
  function oval(shade,x,y,z,w,h,l,pitch=0) {
    parts.push([new THREE.SphereGeometry(1,12,10).scale(w,h,l).rotateX(pitch).translate(x,y,z),shade]);
  }
  oval(dark,0,4.15,-.61,.78,.63,.68);
  oval(color,0,5.22,-.34,.88,1.32,.61,.24);
  oval('#c8d760',0,5.27,-.33,.91,.19,.63,.24);
  oval('#eeede4',0,7.04,.17,.68,.81,.76);
  oval('#243748',0,7.04,.55,.65,.41,.58);
  for (const s of [-1,1]) {
    oval(dark,s*.77,3.76,.06,.38,.46,1.08,.36);
    oval(dark,s*.87,2.6,.67,.29,.97,.33,.16);
    oval(dark,s*.88,1.74,.92,.33,.26,.58);
    oval(dark,s*.85,5.25,.12,.32,.33,.91,.76);
    oval(dark,s*1.06,4.83,.98,.25,.25,.84,-.27);
    oval(dark,s*1.14,5.04,1.63,.27,.24,.32);
  }
  return paintedMesh(parts, finishes);
}

function addContactShadow(display, track, axle) {
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({color: '#081322', opacity: .43, transparent: true, depthWrite: false}));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set((track || 1.1)*1.88, axle*2.16, 1);
  shadow.position.y = .14;
  shadow.material.onBeforeCompile = shader => {
    shader.fragmentShader = 'varying vec2 footprint;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= 1. - smoothstep(.6,1.,length(footprint));');
    shader.vertexShader = 'varying vec2 footprint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n footprint=position.xy;');
  };
  display.add(shadow);
}


// Only instantiated for a hypothetical site that has passed the space and slope checks.
export function transferBuilding(depot, depth, finishes, drop, warehouse) {
  const parts = [];
  const add = (...args) => parts.push(box(...args));
  const steel = '#345461', roof = '#537785', yellow = '#e8b046', dark = '#273238';
  const concrete = '#b6b2a2', cream = '#ddd7c4';
  const w = depot ? 16 : 10;
  add(concrete,w+.32,depth,depot?16:10,0,-depth/2,0,CONCRETE);
  const y = depot ? 5.8 : 3.55, z = depot ? -2 : -1;
  const half = depot ? 5.65 : 3.5;
  if (!warehouse) for (const s of [-1,1]) {
    parts.push([new THREE.BoxGeometry(w+1,.14,half+.16).rotateX(s*.21)
      .translate(0,y+half*.1,z+s*half*.48),roof,METAL]);
    add(steel,w+1,.24,.15,0,y-.07,z+s*half);
    add(steel,.14,y,.14,s*(w/2-.06),y/2,z+half-.6);
    add(steel,.14,y,.14,s*(w/2-.06),y/2,z-half+.6);
    for (let k=0;k<9;k++) {
      // Ventilated gable infill.
      add(k<3 ? steel : '#819298',.13,half*.022,half*(1.97-k*.23),s*w/2,y+k*half*.022,z);
    }
  }
  if (!warehouse) add(steel,w+1,.17,.35,0,y+half*.21,z);
  if (warehouse) {
    for (const x of [-5,0,5]) add(yellow,.1,.025,3.8,x,.015,5.95);
  } else if (depot) {
    add(cream,15.94,y,9.92,0,y/2,z,CONCRETE);
    add('#77756d',16,.93,9.98,0,.465,z,BRICK);
    add(steel,16,.28,10.04,0,4.32,z);
    for (const side of [-1,1]) {
      const x = side*3.67;
      add(dark,5.4,4.15,.18,x,2.08,3.08);
      // Show one partially raised shutter and a shaded stack behind its sill.
      for (let i=0;i<(side < 0 ? 10 : 26);i++) {
        add('#94a0a0',4.96,.14,.12,x,4.02-i*.151,3.2);
      }
      if (side < 0) {
        add('#78634a',3.48,.16,.91,x,.08,3.54,WOOD);
        for (let i=-2;i<=2;i++) for (let j=0;j<(i<1 ? 4 : 2);j++) {
          const px=x+i*.65, py=.38+j*.46;
          add('#ae8152',.63,.44,.75,px,py,3.56);
          add('#dbc69c',.09,.45,.76,px,py,3.56);
          add(cream,.17,.09,.02,px-.15,py+.06,3.94);
        }
      } else {
        add(steel,4.96,.19,.16,x,.18,3.26);
        for (const dx of [-1.65,1.65]) add(dark,.47,.08,.15,x+dx,.62,3.32);
      }
      for (const edge of [-1,1]) {
        add(steel,.24,4.32,.38,x+edge*2.61,2.16,3.15);
        add(dark,.2,.98,.2,x+edge*2.7,.49,3.86);
        for (let j=0;j<3;j++) add(yellow,.21,.14,.21,x+edge*2.7,.22+j*.32,3.86);
        add(yellow,.09,.018,4,x+edge*2.5,.012,5.84);
      }
      for (let k=-6;k<3;k+=2) {
        add(steel,.18,y,.16,side*7.98,y/2,k);
        add(dark,.1,1.15,1.75,side*7.97,4.96,k);
        for (const d of [-.4,.4]) add('#3a5861',.14,.95,.73,side*7.99,4.96,k+d,GLASS);
      }
      add('#fbf3d4',2,.08,.36,x,4.16,3.75);
    }
    for (let k=-6;k<=6;k+=2) {
      add('#557078',1.82,.66,.12,k,5.03,3,GLASS);
      add(steel,.06,.72,.16,k,5.03,3.02);
    }
    parts.push([new THREE.BoxGeometry(15,.15,2.5).rotateX(.075).translate(0,4.41,4.04),steel,METAL]);
    for (const x of [-7,0,7]) {
      parts.push([new THREE.BoxGeometry(.13,.14,2.3).rotateX(-.43).translate(x,3.83,4),steel]);
    }
  } else {
    add(cream,9.9,3.5,.28,0,1.75,-3.94,CONCRETE);
    add(steel,9.96,.88,.34,0,.44,-3.94);
    for (const x of [-3,0,3]) {
      add(steel,.18,3.5,.18,x,1.75,1.93);
      add('#989487',.4,.79,.4,x,.4,1.93,CONCRETE);
      add(steel,2.5,.92,.12,x,.46,.33);
      add('#b8a784',2.58,.13,.84,x,1,.33,WOOD);
      add('#f6ebd0',1.38,.08,.24,x,3.23,-1);
      add(steel,2.52,.74,.12,x,2.11,-3.77);
      add('#788d8a',2.33,.58,.14,x,2.11,-3.73,GLASS);
      add(yellow,.1,.03,2.16,x,.02,3.61);
    }
    add(steel,10,.33,.18,0,y-.24,1.92);
  }
  // Stacked cartons on timber skids, clear of loading lanes.
  for (const x of depot ? [-7,7] : [-4,4]) {
    const front = depot ? 5.52 : 2.95;
    for (const d of [-.46,0,.46]) add('#755837',.16,.14,1,x+d,.07,front,WOOD);
    add('#b99261',1.27,.09,1.1,x,.16,front,WOOD);
    for (const col of [-.3,.3]) for (let j=0;j<3;j++) {
      add('#b88958',.58,.42,.84,x+col,.42+j*.44,front);
      add('#d8bd90',.09,.43,.85,x+col,.42+j*.44,front);
      add('#ede5cc',.21,.11,.02,x+col+.12,.48+j*.44,front+.42);
    }
  }
  // Steps descend from the platform into the sampled grade. No driveway is
  // inferred between the hypothetical facility and the road access point.
  const n = Math.min(depot ? 17 : 10, Math.max(1,Math.ceil(drop/.18)));
  const run = n*.24;
  const rise = drop/n;
  const front = depot ? 8 : 5;
  for (let i=0;i<n;i++) {
    add(concrete,2.4,depth, .245,0,-depth/2-i*rise,front+(i+.5)*.24,CONCRETE);
    add('#cab370',2.4,.025,.052,0,-i*rise+.01,front+(i+.92)*.24);
  }
  for (const side of [-1,1]) {
    for (const t of [0,1]) add(steel,.07,1,.07,1.17*side,.47-t*drop,front+t*run);
    parts.push([new THREE.BoxGeometry(.08,.08,Math.hypot(run,drop)+.1)
      .rotateX(Math.atan2(drop,run)).translate(1.17*side,.94-drop/2,front+run/2),steel]);
  }
  // Small electrical service cabinet and conduit on the side wall.
  if (depot && !warehouse) {
    add('#a8abaa',.32,.91,.75,8.13,1.55,-2.74);
    add(steel,.08,3.21,.07,8.11,3.6,-2.74);
    add(dark,.07,.23,.38,8.31,1.68,-2.74);
  }
  const mesh = paintedMesh(parts,finishes);
  if (warehouse) {
    const building = warehouse.clone();
    building.position.z = z;
    mesh.add(building);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
