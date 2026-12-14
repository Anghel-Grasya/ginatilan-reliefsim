import test from 'node:test';
import assert from 'node:assert/strict';
import {Playback, buildPath, samplePath} from './web/playback.mjs';

const points = [[0, 0, 0], [0, 0, 20], [80, 0, 20]];
const phases = [['LOAD', 0], ['LOAD_COMPLETE', 4], ['DEPART', 4], ['ARRIVE', 14],
  ['DELIVER', 17], ['RETURN_DEPART', 17], ['RETURN_ARRIVE', 27], ['AVAILABLE', 27]];

function fixture(fleet = 1) {
  const vehicles = Array.from({length: fleet}, (_, i) => ({id: i + 1, type: 'truck', start_node: 0}));
  const events = vehicles.flatMap(({id}) => phases.map(([type, minute]) => ({
    type, minute, vehicle: id, trip_id: id, destination_id: 'receiver', destination: 'Synthetic receiver', quantity: 100,
  }))).sort((a, b) => a.minute - b.minute || a.vehicle - b.vehicle);
  return {stock: fleet * 100, demand: fleet * 100, playback: {
    version: 1, vehicles, events, duration_min: 27,
    routes: {receiver: {nodes: [0, 1, 2], return_nodes: [2, 1, 0]}},
  }};
}

test('sampling uses distance through each node and points along the active segment', () => {
  const path = buildPath(points, [0, 1, 2]);
  assert.deepEqual(samplePath(path, .1), {x: 0, z: 10, heading: 0});
  assert.deepEqual(samplePath(path, .6), {x: 40, z: 20, heading: Math.PI / 2});
  const reverse = buildPath(points, [2, 1, 0]);
  assert.deepEqual(samplePath(reverse, .6), {x: 20, z: 20, heading: -Math.PI / 2});
  assert.deepEqual(samplePath(buildPath(points, [0]), .9), {x: 0, z: 0, heading: 0});
});

test('arrival keeps cargo and demand until Python delivery, return completes the trip', () => {
  const player = new Playback(fixture(), points);
  const vehicle = player.vehicles.get(1);
  const checkStock = () => assert.equal(player.supply + vehicle.loading + vehicle.cargo + player.delivered, 100);
  player.start();
  assert.equal(vehicle.status, 'Loading');
  checkStock();
  player.advance(6);
  assert.equal(vehicle.status, 'Outbound');
  assert.deepEqual(player.pose(vehicle), {x: 0, z: 20, heading: 0});
  checkStock();
  player.advance(8);
  assert.equal(vehicle.status, 'Unloading');
  assert.equal(vehicle.cargo, 100);
  assert.equal(player.demand, 100);
  assert.equal(player.delivered, 0);
  checkStock();
  player.advance(3);
  assert.equal(player.delivered, 100);
  assert.equal(player.demand, 0);
  assert.equal(player.completedTrips, 0);
  checkStock();
  player.advance(1);
  assert.deepEqual(player.pose(vehicle), {x: 70, z: 20, heading: -Math.PI / 2});
  player.advance(9);
  assert.equal(player.completedTrips, 1);
  assert.equal(vehicle.status, 'Available');
  assert.deepEqual([player.pose(vehicle).x, player.pose(vehicle).z], [0, 0]);
});

test('Python request events without a vehicle appear in playback without changing inventory', () => {
  const result = fixture();
  result.playback.events.unshift({type: 'REQUEST', minute: 0, vehicle: null, trip_id: null,
    destination_id: 'unsnapped', destination: 'Unreachable candidate', quantity: 10});
  result.demand += 10;
  const player = new Playback(result, points);
  assert.equal(player.start()[0].type, 'REQUEST');
  assert.equal(player.demand, 110);
  assert.equal(player.vehicles.get(1).loading, 100);
  player.advance(27);
  assert.equal(player.demand, 10);
});

test('pause holds positions, resume advances time and reset restores inventory', () => {
  const player = new Playback(fixture(), points);
  player.start();
  player.advance(7);
  player.pause();
  const pose = player.pose(player.vehicles.get(1));
  assert.deepEqual(player.advance(100), []);
  assert.equal(player.minute, 7);
  assert.deepEqual(player.pose(player.vehicles.get(1)), pose);
  player.resume();
  player.advance(1);
  assert.equal(player.minute, 8);
  assert.notDeepEqual(player.pose(player.vehicles.get(1)), pose);
  player.reset();
  assert.deepEqual([player.minute, player.mode, player.supply, player.demand, player.delivered], [0, 'ready', 100, 100, 0]);
});

test('concurrent vehicles replay identical events and results at every speed', () => {
  const result = fixture(2);
  for (const speed of [1, 2, 5, 10]) {
    const player = new Playback(result, points);
    player.setSpeed(speed);
    const events = [...player.start(), ...player.advance(5 / speed)];
    assert.deepEqual([...player.vehicles.values()].map(vehicle => [vehicle.id, vehicle.status, vehicle.cargo]),
      [[1, 'Outbound', 100], [2, 'Outbound', 100]]);
    for (let step = 0; player.mode === 'running' && step < 140; step++) events.push(...player.advance(.2));
    assert.equal(player.mode, 'finished');
    assert.deepEqual(events, result.playback.events);
    assert.deepEqual([player.minute, player.supply, player.demand, player.delivered, player.completedTrips], [27, 0, 0, 200, 2]);
  }
});

test('a timeline with no route has no movement, consumed stock or delivery', () => {
  const result = fixture();
  Object.assign(result.playback, {duration_min: 0, events: [], routes: {}});
  const player = new Playback(result, points);
  assert.deepEqual(player.start(), []);
  assert.equal(player.mode, 'finished');
  assert.deepEqual([player.supply, player.demand, player.delivered, player.completedTrips], [100, 100, 0, 0]);
  assert.deepEqual(player.pose(player.vehicles.get(1)), {x: 0, z: 0, heading: 0});
});

test('per-node times from Python slow the vehicle on the slow segment', () => {
  // Segment 1 (20 m) takes 8 of 10 minutes (a climb); segment 2 (80 m) takes 2.
  const path = buildPath(points, [0, 1, 2], [0, 8, 10]);
  assert.deepEqual(samplePath(path, .4), {x: 0, z: 10, heading: 0});          // 4 min: halfway up segment 1
  assert.deepEqual(samplePath(path, .9), {x: 40, z: 20, heading: Math.PI / 2}); // 9 min: halfway along segment 2
  // Same inputs without times still spread evenly over path length.
  assert.deepEqual(samplePath(buildPath(points, [0, 1, 2]), .6), {x: 40, z: 20, heading: Math.PI / 2});
  // Times that do not match the node list are ignored rather than trusted.
  assert.equal(buildPath(points, [0, 1, 2], [0, 5]).times, null);
});

test('playback uses Python terrain legs for vehicle position', () => {
  const result = fixture();
  result.playback.routes.receiver = {nodes: [0, 1, 2], return_nodes: [2, 1, 0],
    outbound_cumulative_min: [0, 8, 10], return_cumulative_min: [0, 2, 10]};
  const player = new Playback(result, points);
  const vehicle = player.vehicles.get(1);
  player.start();
  player.advance(8);  // minute 8: DEPART at 4, ARRIVE at 14, so 4 of 10 minutes elapsed
  assert.deepEqual(player.pose(vehicle), {x: 0, z: 10, heading: 0});
});

test('playback reports live speed and cumulative fuel', () => {
  const result = fixture();
  result.speed_kph = 25;
  result.playback.routes.receiver = {nodes: [0, 1, 2], return_nodes: [2, 1, 0],
    distance_m: 1000, outbound_cumulative_min: [0, 8, 10], return_cumulative_min: [0, 2, 10]};
  result.playback.events.find(event => event.type === 'DEPART').outbound_fuel_l = 4;
  result.playback.events.find(event => event.type === 'RETURN_DEPART').return_fuel_l = 3;
  result.playback.events.find(event => event.type === 'RETURN_ARRIVE').fuel_l = 7;
  result.playback.events.find(event => event.type === 'RETURN_ARRIVE').return_fuel_l = 3;
  const player = new Playback(result, points);
  const vehicle = player.vehicles.get(1);
  player.start();
  assert.equal(player.speedKph(vehicle), 0);
  assert.equal(player.liveFuelL(vehicle), 0);
  player.advance(8);
  assert.ok(player.speedKph(vehicle) > 0);
  assert.ok(player.liveFuelL(vehicle) > 0);
  player.advance(6);
  assert.ok(player.liveFuelL(vehicle) >= 4);
  player.advance(3);
  player.advance(10);
  assert.equal(player.liveFuelL(vehicle), 7);
});
