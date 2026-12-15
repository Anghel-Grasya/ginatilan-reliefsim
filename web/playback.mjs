// Derived from the local projection of Python's ordered graph-node sequence.
export function buildPath(points, nodes, cumulativeMin = null) {
  const positions = nodes.map(node => points[node]);
  const lengths = [0];
  for (let i = 1; i < positions.length; i++) {
    const [x, , z] = positions[i];
    const [previousX, , previousZ] = positions[i - 1];
    lengths.push(lengths[i - 1] + Math.hypot(x - previousX, z - previousZ));
  }
  const times = Array.isArray(cumulativeMin) && cumulativeMin.length === nodes.length
    && cumulativeMin.at(-1) > 0 ? cumulativeMin : null;
  return {positions, lengths, times};
}

export function samplePath(path, fraction) {
  const {positions} = path;
  const axis = path.times ?? path.lengths;
  const total = axis.at(-1);
  if (!total) return {x: positions[0][0], z: positions[0][2], heading: 0};
  const distance = Math.min(1, Math.max(0, fraction)) * total;
  let left = 1, right = axis.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (axis[mid] < distance) left = mid + 1;
    else right = mid;
  }
  while (left < axis.length - 1 && axis[left] === axis[left - 1]) left++;
  const [x, , z] = positions[left - 1];
  const [nextX, , nextZ] = positions[left];
  const length = axis[left] - axis[left - 1];
  const t = length ? (distance - axis[left - 1]) / length : 0;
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
    this.tripOutboundFuel = new Map();
    this.tripReturnFuel = new Map();
    this.tripFuel = new Map();
    for (const event of this.timeline.events) {
      if (event.type === 'ARRIVE') this.arrivals.set(event.trip_id, event.minute);
      if (event.type === 'RETURN_ARRIVE') this.returns.set(event.trip_id, event.minute);
      if (event.type === 'RETURN_ARRIVE' && Number.isFinite(event.fuel_l)) {
        this.tripFuel.set(event.trip_id, event.fuel_l);
      }
      if (event.type === 'DEPART' && Number.isFinite(event.outbound_fuel_l)) {
        this.tripOutboundFuel.set(event.trip_id, event.outbound_fuel_l);
      }
      if (event.type === 'RETURN_DEPART' && Number.isFinite(event.return_fuel_l)) {
        this.tripReturnFuel.set(event.trip_id, event.return_fuel_l);
      }
      if (event.type === 'RETURN_ARRIVE' && Number.isFinite(event.return_fuel_l)
          && !this.tripReturnFuel.has(event.trip_id)) {
        this.tripReturnFuel.set(event.trip_id, event.return_fuel_l);
      }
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
    this.completedFuelL = 0;
    this.vehicles = new Map(this.timeline.vehicles.map(vehicle => {
      const [x, , z] = this.points[vehicle.start_node];
      return [vehicle.id, {...vehicle, status: 'Available', cargo: 0, loading: 0,
        destination: null, destinationId: null, leg: null, outboundFuelL: 0, returnFuelL: 0,
        completedFuelL: 0, activeTripFuelL: 0, activeSpeedKph: 0, cargoKg: 0,
        tripId: null, payloadUtilizationPct: 0,
        stationary: {x, z, heading: 0}}];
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
    switch (event.type) {
      case 'LOAD':
        this.supply -= event.quantity;
        vehicle.loading = event.quantity;
        vehicle.tripId = event.trip_id;
        vehicle.destination = event.destination;
        vehicle.destinationId = event.destination_id;
        vehicle.status = 'Loading';
        vehicle.stationary = samplePath(paths.outbound, 0);
        break;
      case 'LOAD_COMPLETE':
        vehicle.loading = 0;
        vehicle.cargo = event.quantity;
        vehicle.cargoKg = Number.isFinite(event.cargo_weight_kg) ? event.cargo_weight_kg : 0;
        vehicle.status = 'Loaded';
        break;
      case 'DEPART':
        vehicle.status = 'Outbound';
        vehicle.payloadUtilizationPct = Number.isFinite(event.payload_utilization_pct)
          ? event.payload_utilization_pct : 0;
        const outboundPath = Array.isArray(event.outbound_cumulative_min)
          ? buildPath(this.points, this.timeline.routes[event.destination_id].nodes, event.outbound_cumulative_min)
          : paths.outbound;
        vehicle.leg = {path: outboundPath, start: event.minute, end: this.arrivals.get(event.trip_id)};
        vehicle.activeSpeedKph = Number.isFinite(event.average_speed_kph) ? event.average_speed_kph : 0;
        vehicle.outboundFuelL = this.tripOutboundFuel.get(event.trip_id)
          ?? (this.tripFuel.get(event.trip_id) ?? 0) / 2;
        vehicle.activeTripFuelL = vehicle.outboundFuelL;
        break;
      case 'ARRIVE':
        vehicle.status = 'Unloading';
        vehicle.stationary = samplePath(paths.outbound, 1);
        vehicle.leg = null;
        vehicle.activeSpeedKph = 0;
        this.completedFuelL += vehicle.outboundFuelL || 0;
        vehicle.completedFuelL += vehicle.outboundFuelL || 0;
        vehicle.outboundFuelL = 0;
        vehicle.activeTripFuelL = 0;
        break;
      case 'DELIVER':
        this.delivered += event.quantity;
        this.demand -= event.quantity;
        vehicle.cargo = 0;
        vehicle.cargoKg = 0;
        vehicle.payloadUtilizationPct = 0;
        vehicle.status = 'Delivered';
        break;
      case 'RETURN_DEPART':
        vehicle.status = 'Returning';
        vehicle.payloadUtilizationPct = 0;
        const returnPath = Array.isArray(event.return_cumulative_min)
          ? buildPath(this.points, this.timeline.routes[event.destination_id].return_nodes, event.return_cumulative_min)
          : paths.returning;
        vehicle.leg = {path: returnPath, start: event.minute, end: this.returns.get(event.trip_id)};
        vehicle.activeSpeedKph = Number.isFinite(event.average_speed_kph) ? event.average_speed_kph : 0;
        vehicle.returnFuelL = this.tripReturnFuel.get(event.trip_id)
          ?? (this.tripFuel.get(event.trip_id) ?? 0) / 2;
        vehicle.activeTripFuelL = vehicle.returnFuelL;
        break;
      case 'RETURN_ARRIVE':
        this.completedTrips++;
        vehicle.stationary = samplePath(paths.returning, 1);
        vehicle.leg = null;
        vehicle.activeSpeedKph = 0;
        this.completedFuelL += vehicle.returnFuelL || 0;
        vehicle.completedFuelL += vehicle.returnFuelL || 0;
        vehicle.returnFuelL = 0;
        vehicle.activeTripFuelL = 0;
        break;
      case 'AVAILABLE':
        vehicle.status = 'Available';
        vehicle.destination = null;
        break;
    }
  }

  pose(vehicle) {
    if (!vehicle.leg) return vehicle.stationary;
    const {path, start, end} = vehicle.leg;
    return samplePath(path, end === start ? 1 : (this.minute - start) / (end - start));
  }

  liveFuelL(vehicle) {
    if (!vehicle.leg) return vehicle.completedFuelL || 0;
    const {start, end} = vehicle.leg;
    const fraction = end === start ? 1 : Math.min(1, Math.max(0,
      (this.minute - start) / (end - start)));
    if (vehicle.status === 'Outbound') {
      return (vehicle.completedFuelL || 0) + (vehicle.outboundFuelL || 0) * fraction;
    }
    if (vehicle.status === 'Returning') {
      return (vehicle.completedFuelL || 0) + (vehicle.returnFuelL || 0) * fraction;
    }
    return vehicle.completedFuelL || 0;
  }

  speedKph(vehicle) {
    if (!vehicle.leg) return 0;
    const {path, start, end} = vehicle.leg;
    if (end === start) return 0;
    const fraction = Math.min(1, Math.max(0, (this.minute - start) / (end - start)));
    const profile = vehicle.destinationId == null ? null
      : this.result.route_profiles?.[vehicle.destinationId];
    if (!path.times || path.times.length < 2) {
      if (vehicle.activeSpeedKph) return vehicle.activeSpeedKph;
      if (profile) return vehicle.status === 'Outbound'
        ? (profile.avg_out_kph ?? this.result.speed_kph ?? 0)
        : (profile.avg_return_kph ?? this.result.speed_kph ?? 0);
      return this.result.speed_kph ?? 0;
    }
    const elapsedMin = fraction * path.times.at(-1);
    let left = 1;
    while (left < path.times.length - 1 && path.times[left] < elapsedMin) left++;
    const timeDelta = path.times[left] - path.times[left - 1];
    if (timeDelta <= 0) return 0;
    const route = this.timeline.routes[vehicle.destinationId];
    const routeKm = route ? route.distance_m / 1000 : 0;
    const projectionKm = path.lengths.at(-1);
    const segmentProjectionKm = path.lengths[left] - path.lengths[left - 1];
    if (!projectionKm || !segmentProjectionKm || !routeKm) return 0;
    return routeKm * (segmentProjectionKm / projectionKm) / (timeDelta / 60);
  }
}
