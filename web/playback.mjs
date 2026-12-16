// Derived from the local projection of Python's ordered graph-node sequence.
const BASE_SPEED_KPH = {
  truck: 25, elf_van: 40, l300: 45, elf_dropside: 40, six_wheeler: 35,
  hilux: 50, innova: 50, vios: 50, car: 35, motorcycle: 30,
};

export function buildPath(points, nodes, cumulativeMinutes) {
  const positions = nodes.map(node => points[node]);
  const lengths = [0];
  for (let i = 1; i < positions.length; i++) {
    const [x, , z] = positions[i];
    const [previousX, , previousZ] = positions[i - 1];
    lengths.push(lengths[i - 1] + Math.hypot(x - previousX, z - previousZ));
  }
  if (cumulativeMinutes !== undefined && (!Array.isArray(cumulativeMinutes)
      || cumulativeMinutes.length !== nodes.length || cumulativeMinutes[0] !== 0
      || cumulativeMinutes.some((minute, i) => !Number.isFinite(minute)
        || (i > 0 && minute <= cumulativeMinutes[i - 1])))) {
    throw new Error('Python returned an invalid terrain travel timeline');
  }
  return {positions, lengths, cumulativeMinutes};
}

export function samplePath(path, fraction, leg) {
  const {positions, lengths, cumulativeMinutes} = path;
  const offsets = cumulativeMinutes ?? lengths;
  const total = offsets.at(-1);
  if (!total) return {x: positions[0][0], z: positions[0][2], heading: 0};
  const progress = Math.min(1, Math.max(0, fraction)) * total;
  let left = 1, right = offsets.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (offsets[mid] < progress) left = mid + 1;
    else right = mid;
  }
  while (left < offsets.length - 1 && offsets[left] === offsets[left - 1]) left++;
  const [x, , z] = positions[left - 1];
  const [nextX, , nextZ] = positions[left];
  const span = offsets[left] - offsets[left - 1];
  const t = span ? (progress - offsets[left - 1]) / span : 0;
  // The timeline fraction is time-based on terrain. Use the same segment and
  // interpolation as the vehicle to measure progress along the projected route.
  if (leg) {
    const covered = lengths[left - 1] + (lengths[left] - lengths[left - 1]) * t;
    leg.distanceFraction = lengths.at(-1) ? covered / lengths.at(-1) : null;
  }
  return {x: x + (nextX - x) * t, z: z + (nextZ - z) * t,
    heading: Math.atan2(nextX - x, nextZ - z)};
}

export class Playback {
  constructor(result, points) {
    if (result.playback?.version !== 1) throw new Error('Python did not return a compatible vehicle timeline');
    this.result = result;
    this.timeline = result.playback;
    this.points = points;
    this.speed = 1;
    this.paths = new Map(Object.entries(this.timeline.routes).map(([id, route]) => [id, {
      outbound: buildPath(points, route.nodes, route.outbound_cumulative_min),
      returning: buildPath(points, route.return_nodes, route.return_cumulative_min),
    }]));
    this.arrivals = new Map();
    this.returns = new Map();
    this.tripStats = new Map((result.trip_stats ?? []).map(stats => [stats.trip_id, stats]));
    this.schedules = new Map(this.timeline.vehicles.map(v => [v.id, []]));
    for (const event of this.timeline.events) {
      if (event.type !== 'REQUEST') this.schedules.get(event.vehicle)?.push(event);
      if (event.type === 'ARRIVE') this.arrivals.set(event.trip_id, event.minute);
      if (event.type === 'RETURN_ARRIVE') this.returns.set(event.trip_id, event.minute);
    }
    this.reset();
  }

  reset() {
    this.mode = 'ready';
    this.minute = 0;
    this.cursor = 0;
    this.supply = this.result.stock;
    this.demand = this.result.demand;
    this.delivered = 0;
    this.completedTrips = 0;
    this.vehicles = new Map(this.timeline.vehicles.map(vehicle => {
      const [x, , z] = this.points[vehicle.start_node];
      const dispatch = this.schedules.get(vehicle.id).find(e => e.type === 'DEPART');
      const firstPath = this.paths.get(dispatch?.destination_id)?.outbound;
      const heading = firstPath ? samplePath(firstPath, 0).heading : 0;
      return [vehicle.id, {...vehicle, status: 'Available', cargo: 0, loading: 0,
        eventIndex: 0, completedMetres: 0,
        destination: null, destinationId: null, leg: null, trip: null, liveFuelL: 0,
        liveFuelSpentL: 0, cumulativeFuelL: 0,
        baseSpeedKph: this.result.vehicle_profiles?.[vehicle.type]?.base_speed_kph
          ?? BASE_SPEED_KPH[vehicle.type] ?? null,
        stationary: {x, z, heading}}];
    }));
  }

  setSpeed(speed) {
    if (![1, 2, 5, 10].includes(speed)) throw new Error('Unsupported playback speed');
    this.speed = speed;
  }

  start() {
    if (this.mode !== 'ready') return [];
    this.mode = 'running';
    return this.advance(0);
  }

  pause() {
    if (this.mode === 'running') this.mode = 'paused';
  }

  resume() {
    if (this.mode === 'paused') this.mode = 'running';
  }

  advance(realSeconds) {
    if (this.mode !== 'running') return [];
    // Playback baseline is one simulated minute per wall-clock second.
    this.minute = Math.min(this.timeline.duration_min, this.minute + realSeconds * this.speed);
    const current = this.cursor;
    while (this.cursor < this.timeline.events.length && this.timeline.events[this.cursor].minute <= this.minute) {
      this.applyEvent(this.timeline.events[this.cursor++]);
    }
    if (this.minute === this.timeline.duration_min) this.mode = 'finished';
    return this.timeline.events.slice(current, this.cursor);
  }

  applyEvent(event) {
    if (event.type === 'REQUEST') return;
    const vehicle = this.vehicles.get(event.vehicle);
    const paths = this.paths.get(event.destination_id);
    vehicle.eventIndex++;
    if (event.type === 'ARRIVE' || event.type === 'RETURN_ARRIVE') {
      const metres = this.timeline.routes[event.destination_id]?.distance_m;
      vehicle.completedMetres = Number.isFinite(metres) && vehicle.completedMetres !== null
        ? vehicle.completedMetres + metres : null;
    }
    switch (event.type) {
      case 'LOAD':
        this.supply -= event.quantity;
        vehicle.loading = event.quantity;
        vehicle.destination = event.destination;
        vehicle.destinationId = event.destination_id;
        vehicle.status = 'Loading';
        vehicle.stationary = samplePath(paths.outbound, 0);
        break;
      case 'LOAD_COMPLETE':
        vehicle.loading = 0;
        vehicle.cargo = event.quantity;
        vehicle.status = 'Loaded';
        break;
      case 'DEPART':
        vehicle.status = 'Outbound';
        vehicle.leg = {path: paths.outbound, start: event.minute, end: this.arrivals.get(event.trip_id)};
        vehicle.trip = this.tripStats.get(event.trip_id) ?? null;
        vehicle.liveFuelL = vehicle.cumulativeFuelL ?? 0;
        break;
      case 'ARRIVE':
        // Arrival can fall between frames. Settle the full outbound amount
        // before rendering a stationary pose, including after a large time step.
        if (vehicle.trip) {
          vehicle.liveFuelSpentL = vehicle.cumulativeFuelL + (vehicle.trip.outbound_fuel_l ?? 0);
          vehicle.liveFuelL = vehicle.liveFuelSpentL;
        }
        vehicle.status = 'Unloading';
        vehicle.stationary = samplePath(paths.outbound, 1);
        vehicle.leg = null;
        break;
      case 'DELIVER':
        this.delivered += event.quantity;
        this.demand -= event.quantity;
        vehicle.cargo = 0;
        vehicle.status = 'Delivered';
        break;
      case 'RETURN_DEPART':
        vehicle.status = 'Returning';
        vehicle.leg = {path: paths.returning, start: event.minute, end: this.returns.get(event.trip_id)};
        vehicle.liveFuelL = (vehicle.cumulativeFuelL ?? 0)
          + (vehicle.trip?.outbound_fuel_l ?? 0);
        break;
      case 'RETURN_ARRIVE':
        this.completedTrips++;
        vehicle.stationary = samplePath(paths.returning, 1);
        vehicle.leg = null;
        if (vehicle.trip) {
          vehicle.cumulativeFuelL = (vehicle.cumulativeFuelL ?? 0)
            + (vehicle.trip.outbound_fuel_l ?? 0) + (vehicle.trip.return_fuel_l ?? 0);
          vehicle.liveFuelL = vehicle.cumulativeFuelL;
          vehicle.liveFuelSpentL = vehicle.cumulativeFuelL;
        }
        break;
      case 'AVAILABLE':
        vehicle.status = 'Available';
        vehicle.destination = null;
        break;
    }
  }

  // Read after pose() so that terrain timing, speed and the visible marker agree.
  navigation(vehicle) {
    const next = this.schedules.get(vehicle.id)[vehicle.eventIndex];
    const distance = this.timeline.routes[vehicle.destinationId]?.distance_m;
    const fraction = vehicle.leg ? vehicle.leg.distanceFraction
      : vehicle.status === 'Available' ? null : ['Loading', 'Loaded'].includes(vehicle.status) ? 0 : 1;
    const known = Number.isFinite(distance) && Number.isFinite(fraction);
    const covered = !vehicle.leg ? 0 : known ? distance * fraction : null;
    return {
      speed: vehicle.leg ? vehicle.liveSpeedKph : 0,
      driven: covered === null || vehicle.completedMetres === null ? null : vehicle.completedMetres + covered,
      remaining: known ? distance * (1 - fraction) : null,
      progress: known && distance > 0 ? fraction : null,
      next: Number.isFinite(next?.minute) && next.minute >= this.minute
        ? {type: next.type, minutes: next.minute - this.minute} : null,
    };
  }

  pose(vehicle) {
    if (!vehicle.leg) {
      const liveFuelL = vehicle.liveFuelSpentL ?? vehicle.liveFuelL ?? 0;
      return {
        ...vehicle.stationary,
        speedKph: 0,
        liveFuelL,
        remainingFuelL: Math.max(0, (vehicle.tank_litres ?? 0) - liveFuelL),
      };
    }
    const {path, start, end} = vehicle.leg;
    const fraction = end === start ? 1 : Math.min(1, Math.max(0, (this.minute - start) / (end - start)));
    const pose = samplePath(path, fraction, vehicle.leg);
    let speedKph = vehicle.trip?.average_speed_kph
      ?? vehicle.average_speed_kph ?? vehicle.baseSpeedKph ?? null;
    if (Array.isArray(path.cumulativeMinutes) && path.cumulativeMinutes.length === path.lengths.length) {
      const progress = fraction * path.cumulativeMinutes.at(-1);
      let left = 1;
      while (left < path.cumulativeMinutes.length - 1 && path.cumulativeMinutes[left] < progress) left++;
      const minutes = path.cumulativeMinutes[left] - path.cumulativeMinutes[left - 1];
      const kilometres = (path.lengths[left] - path.lengths[left - 1]) / 1000;
      if (minutes > 0) speedKph = kilometres * 60 / minutes;
    }
    const trip = vehicle.trip;
    let liveFuelL = vehicle.liveFuelL ?? 0;
    if (trip) {
      if (vehicle.status === 'Outbound') {
        liveFuelL = (vehicle.cumulativeFuelL ?? 0)
          + (trip.outbound_fuel_l ?? 0) * fraction;
      } else if (vehicle.status === 'Returning') {
        liveFuelL = (vehicle.cumulativeFuelL ?? 0)
          + (trip.outbound_fuel_l ?? 0)
          + (trip.return_fuel_l ?? 0) * fraction;
      }
    }
    vehicle.liveFuelL = liveFuelL;
    vehicle.liveSpeedKph = speedKph;
    vehicle.liveFuelSpentL = liveFuelL;
    return {...pose, speedKph, liveFuelL,
      remainingFuelL: Math.max(0, (vehicle.tank_litres ?? 0) - liveFuelL)};
  }
}
