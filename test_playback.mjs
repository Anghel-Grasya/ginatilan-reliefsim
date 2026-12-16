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

test('terrain playback reaches each node on the outbound and return schedules from Python', () => {
  const result = fixture();
  Object.assign(result.playback.routes.receiver, {
    outbound_cumulative_min: [0, 6, 10],
    return_cumulative_min: [0, 8, 10],
  });
  const player = new Playback(result, points);
  const vehicle = player.vehicles.get(1);
  player.start();
  player.advance(10);
  const outbound = player.pose(vehicle);
  assert.deepEqual([outbound.x, outbound.z, outbound.heading], [0, 20, 0]);
  assert.ok(Math.abs(outbound.speedKph - .2) < 1e-12);
  assert.equal(outbound.liveFuelL, 0);
  player.advance(15);
  const returning = player.pose(vehicle);
  assert.deepEqual([returning.x, returning.z, returning.heading], [0, 20, -Math.PI / 2]);
  player.advance(2);
  assert.equal(player.delivered, 100);
  assert.equal(player.completedTrips, 1);
  assert.equal(player.mode, 'finished');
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
  const outbound = player.pose(vehicle);
  assert.deepEqual([outbound.x, outbound.z, outbound.heading], [0, 20, 0]);
  assert.equal(outbound.speedKph, 25);
  checkStock();
  player.advance(8);
  assert.equal(vehicle.status, 'Unloading');
  assert.equal(vehicle.cargo, 100);
  assert.equal(player.demand, 100);
  assert.equal(player.delivered, 0);
  assert.equal(player.pose(vehicle).speedKph, 0);
  checkStock();
  player.advance(3);
  assert.equal(player.delivered, 100);
  assert.equal(player.demand, 0);
  assert.equal(player.completedTrips, 0);
  checkStock();
  player.advance(1);
  const returning = player.pose(vehicle);
  assert.deepEqual([returning.x, returning.z, returning.heading], [70, 20, -Math.PI / 2]);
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

test('concurrent vehicles keep trip fuel totals isolated', () => {
  const result = fixture(2);
  result.trip_stats = [
    {vehicle: 1, trip_id: 1, outbound_fuel_l: 1, return_fuel_l: .5, average_speed_kph: 25},
    {vehicle: 2, trip_id: 2, outbound_fuel_l: 2, return_fuel_l: 1, average_speed_kph: 25},
  ];
  const player = new Playback(result, points);
  player.vehicles.get(1).tank_litres = 10;
  player.vehicles.get(2).tank_litres = 20;
  player.start();
  player.advance(14);
  assert.deepEqual([...player.vehicles.values()].map(v => player.pose(v).liveFuelL), [1, 2]);
  player.advance(13);
  assert.deepEqual([...player.vehicles.values()].map(vehicle =>
    [vehicle.id, vehicle.cumulativeFuelL, vehicle.liveFuelSpentL]),
  [[1, 1.5, 1.5], [2, 3, 3]]);
  assert.deepEqual([...player.vehicles.values()].map(vehicle =>
    player.pose(vehicle).remainingFuelL), [8.5, 17]);
});

test('a timeline with no route has no movement, consumed stock or delivery', () => {
  const result = fixture();
  Object.assign(result.playback, {duration_min: 0, events: [], routes: {}});
  const player = new Playback(result, points);
  assert.deepEqual(player.start(), []);
  assert.equal(player.mode, 'finished');
  assert.deepEqual([player.supply, player.demand, player.delivered, player.completedTrips], [100, 100, 0, 0]);
  const pose = player.pose(player.vehicles.get(1));
  assert.deepEqual([pose.x, pose.z, pose.heading, pose.speedKph, pose.liveFuelL], [0, 0, 0, 0, 0]);
});

test('navigation follows the active terrain segment and counts completed legs only once', () => {
  const result = fixture(2);
  Object.assign(result.playback.routes.receiver, {
    distance_m: 100, outbound_cumulative_min: [0, 6, 10], return_cumulative_min: [0, 8, 10],
  });
  const player = new Playback(result, points);
  const vehicle = player.vehicles.get(2);
  const read = () => {
    player.pose(vehicle);
    return player.navigation(vehicle);
  };
  player.start();
  assert.deepEqual(read(), {speed: 0, driven: 0, remaining: 100, progress: 0,
    next: {type: 'LOAD_COMPLETE', minutes: 4}});
  player.advance(10);
  assert.equal(read().progress, .2);
  assert.equal(read().remaining, 80);
  assert.equal(read().driven, 20);
  assert.deepEqual(read().next, {type: 'ARRIVE', minutes: 4});
  player.advance(5);
  assert.equal(read().driven, 100);
  assert.equal(read().progress, 1);
  assert.equal(read().speed, 0);
  assert.deepEqual(read().next, {type: 'DELIVER', minutes: 2});
  player.advance(10);
  assert.equal(read().progress, .8);
  assert.equal(read().driven, 180);
  player.advance(2);
  assert.deepEqual(read(), {speed: 0, driven: 200, remaining: null, progress: null, next: null});
  player.reset();
  assert.equal(player.navigation(player.vehicles.get(2)).driven, 0);
});

test('no distance is inferred without a Python route length', () => {
  const player = new Playback(fixture(), points);
  player.start();
  player.advance(9);
  const vehicle = player.vehicles.get(1);
  player.pose(vehicle);
  assert.equal(player.navigation(vehicle).driven, null);
  assert.equal(player.navigation(vehicle).remaining, null);
  assert.equal(player.navigation(vehicle).progress, null);
});
