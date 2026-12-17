import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {vehicleCategory} from './web/local-models.js';

const read = path => readFileSync(new URL(path, import.meta.url));
const server = read('server.py').toString();

test('representative model categories preserve standard and custom profiles', () => {
  for (const type of ['truck','elf_van','custom_truck']) assert.equal(vehicleCategory(type),'truck');
  for (const type of ['motorcycle','custom_motorcycle']) assert.equal(vehicleCategory(type),'bike');
  for (const type of ['car','custom_car']) assert.equal(vehicleCategory(type),'car');
});

test('offline models have a single textured body, embedded buffers and no external URIs', () => {
  for (const name of ['white-box-truck','silver-sedan-car','delivery-motorcycle-with-box',
    'industrial-metal-warehouse','coconut-palm-tree']) {
    const path = 'assets/models/' + name + '.glb';
    assert.ok(server.includes('/' + path));
    const data = read(path);
    assert.equal(data.toString('ascii',0,4),'glTF');
    assert.equal(data.readUInt32LE(4),2);
    assert.equal(data.readUInt32LE(8),data.length);
    const model = JSON.parse(data.toString('utf8',20,20 + data.readUInt32LE(12)));
    assert.equal(model.nodes.length,1);
    assert.equal(model.nodes[0].mesh,0);
    assert.equal(model.meshes[0].primitives.length,1);
    const [primitive] = model.meshes[0].primitives;
    assert.ok(model.accessors[primitive.indices].count <= 60000);
    assert.equal(model.images.length,3);
    assert.ok(model.images.every(image => image.bufferView != null && !image.uri));
    assert.ok(model.buffers.every(buffer => !buffer.uri));
  }
});

test('all new photographic finishes are local and match the original Poly Haven manifests', async () => {
  const {createHash} = await import('node:crypto');
  for (const [name, md5] of Object.entries({
    asphalt_04:'729a3299145b25982a48f2f9e05e7f21',
    grey_plaster_02:'fe17ee482114c15690c2bc853c572bbc',
    corrugated_iron_03:'e066ab142176aee5e974f86c0463c02c',
    grass_path_2:'48cebe95af233211c9469a9bfe2f42f2',
  })) {
    const path = 'assets/materials/' + name + '_diff_1k.jpg';
    assert.ok(server.includes('/' + path));
    assert.equal(createHash('md5').update(read(path)).digest('hex'),md5);
  }
});
