export function vehicleCategory(type) {
  if (type === 'motorcycle' || type === 'custom_motorcycle') return 'bike';
  return ['truck','elf_van','l300','elf_dropside','six_wheeler','hilux','custom_truck'].includes(type)
    ? 'truck' : 'car';
}

// Length in metres, axis to fit, heading and original axle midpoint.
const specs = {
  truck: ['white-box-truck', 6.55, 'z', Math.PI, -.09],
  car: ['silver-sedan-car', 4.55, 'z', 0, .033],
  bike: ['delivery-motorcycle-with-box', 2.1, 'z', 0, 0],
  warehouse: ['industrial-metal-warehouse', 15.8, 'x', 0, 0],
  palm: ['coconut-palm-tree', 1, 'y', 0, 0],
};

async function readModel(loader, [name, metres, axis, yaw, pivot]) {
  const {scene} = await loader.loadAsync('/assets/models/' + name + '.glb');
  const [mesh] = scene.children;
  const {geometry, material} = mesh;
  // Cap GPU memory before the first render. Roughness and metalness share a map.
  for (const texture of [material.map, material.normalMap, material.roughnessMap]) {
    const size = texture === material.map ? 1024 : 512;
    if (!texture || texture.image.width <= size) continue;
    const original = texture.image;
    texture.image = await createImageBitmap(original, {resizeWidth:size, resizeHeight:size,
      resizeQuality:'high', colorSpaceConversion:'none'});
    original.close?.();
  }
  material.metalness = .48;
  material.normalScale.setScalar(.7);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  geometry.computeBoundingBox();
  const {min, max} = geometry.boundingBox;
  const scale = metres / (max[axis] - min[axis]);
  // The motorcycle's centre stand extends below the tyres.
  const base = name === 'delivery-motorcycle-with-box' ? -.733 : min.y;
  geometry.translate(0, -base, -pivot).rotateY(yaw).scale(scale, scale, scale);
  return mesh;
}

export async function loadLocalModels(result, scenario, warnings) {
  const {GLTFLoader} = await import('../vendor/loaders/GLTFLoader.js').catch(() => ({}));
  if (!GLTFLoader) {
    warnings.push('Using simplified models. Local 3D loader unavailable.');
    return {};
  }
  const loader = new GLTFLoader();
  const needed = new Set(result.vehicles?.map(v => vehicleCategory(v.type)));
  needed.add('palm');
  if (!scenario.facilityWays?.[result.start]) needed.add('warehouse');
  const models = {};
  await Promise.all([...needed].map(async key => {
    try {
      models[key] = await readModel(loader, specs[key]);
    } catch {
      warnings.push('Using simplified scenery for ' + specs[key][0] + '.');
    }
  }));
  return models;
}
