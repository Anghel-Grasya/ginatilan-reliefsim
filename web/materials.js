import * as THREE from 'three';

// One set per Live scene. Keep the aerial texture independent of these detail maps.
export function loadFinishes(view) {
  const loader = new THREE.TextureLoader();
  function load(name) {
    const texture = loader.load('/assets/materials/' + name + '_1k.jpg', () => view.requestRender(), undefined, () => {
      // Preserve the base colour if an optional offline texture is missing.
      const pixel = document.createElement('canvas');
      pixel.width = pixel.height = 1;
      const context = pixel.getContext('2d');
      context.fillStyle = name.includes('iron') ? '#bbbbbb' : name.endsWith('arm') ? '#ffe600'
        : name.includes('asphalt') ? '#585858' : '#757575';
      context.fillRect(0, 0, 1, 1);
      texture.image = pixel;
      texture.needsUpdate = true;
      view.requestRender();
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = Math.min(4, view.renderer.capabilities.getMaxAnisotropy());
    return texture;
  }
  return {
    asphalt: load('asphalt_04_diff'), worn: load('asphalt_02_diff'), arm: load('asphalt_02_arm'),
    masonry: load('grey_plaster_02_diff'), iron: load('corrugated_iron_03_diff'),
    ground: load('grass_path_2_diff'),
  };
}

// Per-face finishes let every building share one draw call. UVs use local
// metres, so changing the footprint size does not stretch the sheet metal.
export const PAINT = 0, CONCRETE = 1, METAL = 2, GLASS = 3, WOOD = 4, BRICK = 5, CHROME = 6;
export function finishMesh(geometry, finishes, surfaces) {
  // Material IDs are discrete. Interpolating them can make comparisons with
  // 3.0 and 6.0 fail on scattered fragments of the same window or wheel.
  geometry.setAttribute('finish', new THREE.Uint8BufferAttribute(surfaces, 1));
  const material = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.62});
  material.onBeforeCompile = shader => {
    shader.uniforms.concrete = {value: finishes.masonry};
    shader.uniforms.iron = {value: finishes.iron};
    shader.vertexShader = `
      attribute float finish;
      flat varying float surface;
      varying vec2 detail;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      surface = finish;
      vec3 across = vec3(normal.z, 0., -normal.x);
      across = dot(across,across) > .001 ? normalize(across) : vec3(1.,0.,0.);
      detail = vec2(dot(position, across), dot(position, cross(normal, across)));
    `);
    shader.fragmentShader = `
      flat varying float surface;
      varying vec2 detail;
      uniform sampler2D concrete, iron;
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (surface == 1. || surface == 5.) {
          float grain = texture2D(concrete, detail / 3.5).g;
          diffuseColor.rgb *= clamp(1. + (grain - .46) * 2.1, .48, 1.4);
          if (surface == 5.) {
            vec2 course = detail * vec2(2.4, 5.);
            course.x += .5 * mod(floor(course.y), 2.);
            vec2 grout = smoothstep(vec2(.012), vec2(.024) + fwidth(course), abs(fract(course)-.5));
            diffuseColor.rgb *= .72 + .28 * grout.x * grout.y;
          }
        } else if (surface == 2.) {
          vec3 sheet = texture2D(iron, detail / vec2(3.,4.)).rgb;
          diffuseColor.rgb *= clamp(1. + (sheet - .46) * 5., .48, 1.45);
        } else if (surface == 4.) {
          diffuseColor.rgb *= .35 + 1.35 * texture2D(concrete, detail * vec2(3.,.2)).r;
        }
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (surface == 2.) roughnessFactor = .66;
        if (surface == 1. || surface == 5.) roughnessFactor = .94;
        if (surface == 3. || surface == 6.) roughnessFactor = .21;
      `)
      .replace('#include <opaque_fragment>', `
        // A cheap sky/ground reflection with grazing-angle highlights. No cube pass.
        if (surface == 3. || surface == 6.) {
          vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          float fresnel = pow(1. - abs(dot(normalize(vViewPosition),normal)), 3.);
          vec3 reflection = mix(vec3(.025,.041,.03), vec3(.46,.64,.76), smoothstep(-.12,.13,ray.y));
          reflection *= 1. - .7 * smoothstep(.08,.75,ray.y);
          outgoingLight = mix(outgoingLight, reflection, surface == 3. ? .26 + fresnel*.5 : .65);
        }
        #include <opaque_fragment>
      `);
  };
  return new THREE.Mesh(geometry, material);
}
