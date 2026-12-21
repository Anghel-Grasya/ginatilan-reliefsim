import {indexFacilities, loadPlaces} from "../../web/places.mjs";
import {setupLocation} from "./location.js";
import {loadWorld} from "../../web/api.js";
import * as THREE from "three";
import {lightLandscape, loadLandscape} from "../../web/landscape.js";
import {GISScene} from "../../web/scene.js";
import {loadLocalModels} from "../../web/local-models.js";
import {setupPlayback} from "../../python-ui.js";
import {VEHICLE_SPEED_KPH} from "../gis-planning.js";

const byId = id => document.getElementById(id);
const status = byId("sceneStatus");
const liveRun = byId("liveRun");

// Perspective and presentation belong to Live 3D. The planner keeps its 2D camera.
class LiveScene extends GISScene {
    constructor(world, terrain) {
        super(byId("map"), byId("sceneLabels"), world, null, terrain, {perspective: true, rural: true});
        lightLandscape(this);
        this.camera.fov = 37;
        this.camera.updateProjectionMatrix();
        this.controls.minDistance = 5;
        this.controls.maxDistance = this.span * 7;
        this.controls.maxPolarAngle = Math.PI * .47;
        this.controls.enableDamping = !this.reduced;
        this.controls.addEventListener("start", () => {
            this.cameraMotion = null;
            if (this.view !== "vehicleOrbit") this.view = "free";
            this.showCamera();
        });
        this.otherRoutes = new THREE.Group();
        this.nearRoute = new THREE.Group();
        this.nearAlternatives = new THREE.Group();
        this.scene.add(this.otherRoutes, this.nearRoute, this.nearAlternatives);
        this.ready = true;
        this.preset("overview", false);
    }

    get reduced() { return this.reduceMotion.matches || document.documentElement.dataset.motion === "reduced"; }

    resize() {
        const oldAspect = this.camera.aspect;
        super.resize();
        if (this.view === "follow" && this.followed) this.updateChaseCamera();
        if (this.ready && oldAspect !== this.camera.aspect && ["overview", "top"].includes(this.view)) {
            this.preset(this.view, false);
        }
    }

    preset(mode, smooth = true, focusing = false) {
        if (!focusing) this.clearPlaceHistory?.();
        this.closeFeature?.();
        const from = this.cameraPose();
        // Flush residual drag momentum before calculating a repeatable preset.
        this.controls.autoRotate = false;
        this.controls.enableDamping = false;
        this.controls.update();
        this.cameraMotion = null;
        this.followSnapshot = null;
        this.followed = null;
        this.onFollowChange?.(false);
        this.controls.enabled = true;
        this.controls.enablePan = mode !== "vehicleOrbit";
        this.view = mode;
        this.camera.zoom = 1;
        const target = this.controls.target;
        if (mode === "vehicleOrbit") {
            const model = this.vehicles.get(this.selected)?.model;
            if (!model) return this.preset("overview", false);
            model.userData.display.getWorldPosition(target);
            target.y += model.userData.badgeHeight * .48;
            const distance = model.userData.axle * 6.4;
            const facing = model.userData.display.getWorldQuaternion(new THREE.Quaternion());
            const eye = new THREE.Vector3(.74, .42, 1).applyQuaternion(facing);
            this.camera.position.copy(target).addScaledVector(eye, distance);
            this.controls.autoRotate = !this.reduced;
            this.controls.autoRotateSpeed = .7;
        } else {
            this.controls.autoRotate = false;
            target.copy(this.center);
            const top = mode === "top";
            const offset = top ? new THREE.Vector3(0, 1, .00001) : new THREE.Vector3(-1, .68, -.09);
            const slope = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
            this.camera.position.copy(target).addScaledVector(offset, this.span);
            this.camera.lookAt(target);
            this.camera.updateMatrixWorld();
            // Fit the complete DEM extent, including the near corners in perspective.
            const {min, max} = this.frameBounds;
            const distance = this.camera.position.distanceTo(target);
            let fit = 0;
            for (const x of [min.x, max.x]) for (const z of [min.z, max.z]) {
                const p = new THREE.Vector3(x, this.sampleLocal(x, z), z).applyMatrix4(this.camera.matrixWorldInverse);
                fit = Math.max(fit, distance + p.z + Math.max(Math.abs(p.x) / this.camera.aspect, Math.abs(p.y)) * 1.045 / slope);
            }
            this.camera.position.copy(target).addScaledVector(offset.normalize(), fit);
        }
        this.camera.lookAt(target);
        this.controls.update();
        this.camera.updateProjectionMatrix();
        if (smooth && !this.reduced) this.startCameraMotion(from);
        this.showCamera();
        this.requestRender();
    }

    focusPoint([x, , z], scale = 1, stop = null) {
        const from = this.cameraPose();
        this.preset("overview", false, true);
        this.view = "free";
        if (compact.matches) for (const panel of panels) panel.open = false;
        const offset = new THREE.Vector3(0, 175, 125);
        let height = 4;
        if (stop) {
            // Frame both the footprint and the actual road stop, looking in from the road.
            const dx = stop[0] - x, dz = stop[2] - z;
            const gap = Math.hypot(dx, dz);
            const angle = (gap > 1 ? Math.atan2(dx, dz) : 0) + 1.18;
            offset.set(Math.sin(angle) * 67, 49, Math.cos(angle) * 67);
            scale = Math.max(1, gap / 32) * Math.max(1, 1.22 / this.camera.aspect);
            x += dx * .4;
            z += dz * .4;
            height = 2;
        }
        this.controls.target.set(x, this.sampleLocal(x, z) + height, z);
        this.camera.position.copy(this.controls.target).addScaledVector(offset, scale);
        this.camera.lookAt(this.controls.target);
        this.controls.update();
        if (!this.reduced) this.startCameraMotion(from);
        this.showCamera();
        this.requestRender();
    }

    showCamera() {
        for (const button of document.querySelectorAll("[data-camera]")) {
            button.setAttribute("aria-pressed", String(button.dataset.camera === this.view));
        }
        byId("viewFollow").setAttribute("aria-pressed", String(this.view === "follow"));
    }

    followVehicle(id) {
        this.clearPlaceHistory?.();
        this.closeFeature?.();
        if (!this.vehicles.has(id)) return;
        const from = this.cameraPose();
        if (this.view !== "follow") this.followSnapshot = {...from, view: this.view};
        this.controls.autoRotate = false;
        this.controls.enabled = false;
        this.cameraMotion = null;
        this.followed = id;
        this.view = "follow";
        this.chaseHeading = this.vehicles.get(id).heading;
        this.onFollowChange(true);
        this.updateChaseCamera();
        if (!this.reduced) this.startCameraMotion(from);
        this.showCamera();
        this.requestRender();
    }

    stopFollowing() {
        if (this.view !== "follow") return;
        const {view} = this.followSnapshot;
        if (view !== "free") return this.preset(view);
        this.cameraMotion = null;
        super.stopFollowing();
        this.showCamera();
    }

    updateChaseCamera() {
        const {model, heading} = this.vehicles.get(this.followed);
        const delta = heading - this.chaseHeading;
        const now = performance.now();
        const blend = this.reduced ? 1 : 1 - Math.exp(-(now - (this.chaseTime ?? 0)) / 110);
        this.chaseTime = now;
        this.chaseHeading += blend * Math.atan2(Math.sin(delta), Math.cos(delta));
        const forward = new THREE.Vector3(Math.sin(this.chaseHeading), 0, Math.cos(this.chaseHeading));
        const scale = Math.max(.15, model.userData.axle / 8);
        const target = this.controls.target.copy(model.position).addScaledVector(forward, 11 * scale);
        target.y += 10 * scale;
        const wide = this.camera.aspect >= 1;
        this.camera.position.copy(model.position).addScaledVector(forward, (wide ? -78 : -89) * scale);
        const side = (wide ? 24 : 12) * scale;
        this.camera.position.x += forward.z * side;
        this.camera.position.z -= forward.x * side;
        this.camera.position.y += (wide ? 34 : 39) * scale;
        if (this.cameraMotion) {
            this.cameraMotion.to = this.cameraPose();
            this.animateCamera(performance.now());
        }
        this.camera.lookAt(target);
    }

    // Reuse a single shadow map. Refresh it only on entering a different
    // inspection area, never for moving vehicles on every frame.
    frameSun(target, distance) {
        if (!this.sun.castShadow) return;
        const {shadow} = this.sun;
        const extent = distance < 210 ? 145 : 725;
        const center = extent === 145 ? target : this.town;
        if (shadow.camera.right === extent && this.sun.target.position.distanceTo(center) < extent*.5) return;
        this.sun.target.position.copy(center);
        this.sun.position.copy(center).add(new THREE.Vector3(-740,825,-930));
        Object.assign(shadow.camera, {left:-extent,right:extent,bottom:-extent,top:extent});
        shadow.camera.updateProjectionMatrix();
        shadow.normalBias = extent === 145 ? .13 : .55;
        this.renderer.shadowMap.needsUpdate = true;
    }

    prepareCamera() {
        const {camera, controls, span, center} = this;
        const target = controls.target;
        if (controls.enabled && !this.cameraMotion) {
            target.x = THREE.MathUtils.clamp(target.x, center.x - span / 2, center.x + span / 2);
            target.z = THREE.MathUtils.clamp(target.z, center.z - span / 2, center.z + span / 2);
            target.y = THREE.MathUtils.clamp(target.y, this.sampleLocal(target.x, target.z), this.frameBounds.max.y + 50);
        }
        // Keep the sight line above ridges in close views, without moving the vehicle.
        const distance = camera.position.distanceTo(target);
        this.frameSun(target, distance);
        const eye = camera.position;
        for (let i = 1; i <= (distance < 1000 ? 8 : 1); i++) {
            const t = distance < 1000 ? i / 8 : 1;
            const height = this.sampleLocal(target.x + (eye.x - target.x) * t, target.z + (eye.z - target.z) * t);
            eye.y = Math.max(eye.y, target.y + (height + Math.min(6, 12 * t) - target.y) / t);
        }
        // Reserve clearance through the line of sight, including the camera's near plane.
        if (distance < 300 && this.scenery.visible && this.buildingBounds?.length) {
            const sight = new THREE.Ray(target, eye.clone().sub(target).normalize());
            const hit = new THREE.Vector3();
            for (const bounds of this.buildingBounds.concat(this.bayBounds ?? [])) {
                if (bounds.containsPoint(target) || !sight.intersectBox(bounds, hit)) continue;
                const fraction = hit.distanceTo(target) / distance;
                if (fraction > 1 || fraction < .05) continue;
                eye.y = Math.max(eye.y, target.y + (bounds.max.y + 2 - target.y) / fraction);
            }
        }
        camera.lookAt(target);
        // Preserve sub-metre depth separation at municipal overview distances.
        const near = THREE.MathUtils.clamp(Math.floor(distance / 120), 1, 100);
        if (camera.near !== near) {
            camera.near = near;
            camera.updateProjectionMatrix();
        }
        this.scene.fog.near = Math.max(130, distance - span * .36);
        this.scene.fog.far = distance + (distance < 1000 ? 4200 : span * 1.25);
        const close = distance < 1200;
        this.nearRoute.visible = close && this.routesEnabled;
        this.routeLayer.visible = !close && this.routesEnabled;
        this.otherRoutes.visible = !close && this.routesEnabled;
        this.nearAlternatives.visible = close && this.routesEnabled;
        if (this.close !== close) {
            this.close = close;
            this.roadLayer.children.forEach((mesh, i) => {
                const overview = i < 3 ? "#ead6a7" : "#cdd7d0";
                const pavement = mesh.name.endsWith('track') ? '#897a63' : i < 3 ? '#636564' : '#75736a';
                const casing = close ? "#958367" : "#344044";
                mesh.material.color.set(mesh.name ? (close ? pavement : overview) : casing);
            });
        }
        controls.enableDamping = !this.reduced;
        controls.autoRotate = this.view === "vehicleOrbit" && !this.reduced;
        if (controls.autoRotate) this.requestRender();
        const arrow = byId("northArrow");
        arrow.style.transform = `rotate(${Math.atan2(eye.x - target.x, eye.z - target.z)}rad)`;
    }

    showRoute(nodes) {
        this.watchedNodes = nodes;
        const links = nodes.slice(1).map((node, i) => [this.points[nodes[i]], this.points[node]]);
        this.overlay(this.routeLayer, links, "#36ffdc", 39, 5);
        this.overlay(this.nearRoute, links, "#42ad99", .39, 5);
        for (const layer of [this.routeLayer, this.nearRoute]) {
            for (const line of layer.children) line.material.fog = false;
        }
    }

    updateVehicles(poses) {
        // Smooth only the orientation. The sampler's x and z are always authoritative.
        const now = performance.now();
        const blend = this.reduced ? 1 : 1 - Math.exp(-(now - (this.lastUpdate ?? 0)) / 75);
        this.lastUpdate = now;
        for (const [id, pose] of poses) {
            const previous = this.vehicles.get(id);
            if (previous.status === pose.status && ["Outbound", "Returning"].includes(pose.status)) {
                const delta = pose.heading - previous.heading;
                pose.heading = previous.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * blend;
            }
        }
        // Fuel totals are in Live status. Keep the map badge short enough to stay legible.
        super.updateVehicles(poses.map(([id, {x, z, heading, status, loading, cargo, speedKph}]) =>
            [id, {x, z, heading, status, loading, cargo, speedKph}]));
        this.spaceVehicles();
        if (this.view === "vehicleOrbit" && !this.cameraMotion) {
            const target = this.vehicles.get(this.selected).model.userData.display.getWorldPosition(new THREE.Vector3());
            target.y += this.vehicles.get(this.selected).model.userData.badgeHeight * .48;
            this.camera.position.add(target.clone().sub(this.controls.target));
            this.controls.target.copy(target);
        }
    }

    // The route sampler, Follow target, coordinates and mini-map all use the
    // outer pivot. Spread only coincident symbols across a narrow road strip.
    spaceVehicles() {
        const fleet = [...this.vehicles.values()];
        const columns = Math.min(fleet.length, Math.ceil(Math.sqrt(fleet.length * 2)));
        const rows = Math.ceil(fleet.length / columns);
        // Stable slots prevent the parked vehicles from changing rows as one
        // leaves. Use separation, not a timer, so pausing also freezes spacing.
        fleet.forEach(({model, label}, i) => {
            const {display, badgeHeight, track, axle} = model.userData;
            let nearest = Infinity;
            const orientation = model.quaternion.clone();
            for (let j = fleet.length - 1; j >= 0; j--) {
                if (i === j) continue;
                const other = fleet[j].model;
                const distance = Math.hypot(model.position.x - other.position.x, model.position.z - other.position.z);
                nearest = Math.min(nearest, distance);
                // Face the same way at the stop, even for an available vehicle
                // with no outbound path. Restore each heading as paths diverge.
                if (j < i && distance < axle * 3.3) {
                    orientation.slerp(other.quaternion, 1 - THREE.MathUtils.smoothstep(distance, 0, axle * 3.3));
                }
            }
            const spread = 1 - THREE.MathUtils.smoothstep(nearest, axle * 3.3, axle * 7);
            const width = Math.max(1.24, track * 3);
            const parkedScale = fleet.length <= 2 ? 1 : Math.min(1, 6 / (columns * width), 9 / (rows * axle * 3.6));
            const scale = THREE.MathUtils.lerp(1, parkedScale, spread);
            const offset = (i % columns - (columns - 1) / 2) * width;
            const along = (Math.floor(i / columns) - (rows - 1) / 2) * axle * 3.6;
            display.position.set(offset, 0, along).multiplyScalar(spread * parkedScale).applyQuaternion(orientation);
            const point = label.position.copy(model.position).add(display.position);
            if (spread) {
                const {x, z} = model.position;
                display.position.y = this.sampleLocal(point.x, point.z) - this.sampleLocal(x, z);
                point.y = model.position.y + display.position.y;
            }
            const inverse = model.quaternion.clone().invert();
            display.position.applyQuaternion(inverse).divideScalar(model.scale.x);
            display.quaternion.copy(inverse).multiply(orientation);
            display.scale.setScalar(scale);
            point.y += badgeHeight * scale + .25;
            label.spaced = spread > 0;
            const note = label.spaced ? "Shared position · vehicles spaced for display" : "";
            if (label.element.title !== note) label.element.title = note;
        });
    }

    labelObstructed(x, y, half) {
        return this.exclusions.some(box => x + half > box.left && x - half < box.right
            && y + 16 > box.top && y - 16 < box.bottom);
    }

    updateLabels() {
        const origin = this.canvas.getBoundingClientRect();
        this.exclusions = [...document.querySelectorAll(
            ".camera-tools, .overlay, .map-key, .compass, .map-credit, #featureDetails, .place-search"
        )].flatMap(element => {
            const box = element.getBoundingClientRect();
            return box.width ? [{left: box.left - origin.left, right: box.right - origin.left,
                top: box.top - origin.top, bottom: box.bottom - origin.top}] : [];
        });
        super.updateLabels();
        const placed = [];
        const width = this.canvas.clientWidth;
        // Reserve the selected place before stacking nearby facility badges.
        const focus = this.focusedPlace && this.placeLabels.find(label => label.place === this.focusedPlace);
        if (focus) {
            const p = focus.position.clone().project(this.camera);
            if (Math.abs(p.z) <= 1) placed.push({
                x: (1 + p.x) * width / 2, y: (1 - p.y) * this.canvas.clientHeight / 2 + 22,
                half: focus.place.name.length * 4 + 12,
            });
        }
        const rightOpen = !compact.matches && (byId("statusPanel").open || byId("summaryPanel").open);
        const leftOpen = !compact.matches && document.querySelector(".left-stack .overlay[open]");
        const priority = label => {
            if (label.facility && label.node === this.selectedSite) return 4;
            if (label.vehicleId === this.selected) return 3;
            if (label.closure) return 2;
            if (label.accessNode != null) return 0;
            if (label.vehicleId) return 2;
            return label.facility ? 1 : 0;
        };
        const badges = [...this.labels].sort((a, b) => priority(b) - priority(a));
        for (const label of badges) {
            const el = label.element;
            if (el.classList.contains("north-label") || el.classList.contains("town-label")) {
                el.hidden = true;
                continue;
            }
            if (label.closure && !this.blockLayer.visible) el.hidden = true;
            if (label.accessNode != null && (!this.close || label.accessNode !== this.selectedSite
                || [...this.vehicles.values()].some(v => v.model.position.distanceTo(label.position) < 5))) el.hidden = true;
            if (label.vehicleId) {
                const watched = label.vehicleId === this.selected;
                el.classList.toggle("show-phase", watched);
            }
            if (el.hidden) continue;
            const anchor = parseFloat(el.style.left), y = parseFloat(el.style.top);
            const small = label.facility && label.node !== this.selectedSite && (!this.close || width < 600);
            el.classList.toggle("compact-pin", Boolean(small));
            const shared = label.spaced && !this.close;
            if (label.vehicleId) el.classList.toggle("shared-stop", Boolean(shared));
            const half = label.facility ? (small ? 22 : 92) : label.accessNode != null ? 54
                : !shared && label.vehicleId === this.selected ? (width < 820 ? 20 : 108) : 18;
            // Keep the badge outside the expanded side panels. The leader
            // still points to the same projected location.
            const left = leftOpen ? 265 : 4, right = width - (rightOpen ? 253 : 4);
            const preferred = shared ? anchor + (label.vehicleId % 2 ? -47 : 47) : anchor;
            const x = anchor >= left && anchor <= right
                ? THREE.MathUtils.clamp(preferred, left + half, right - half) : anchor;
            el.style.left = x + "px";
            el.style.setProperty("--pin-offset", (anchor - x) + "px");
            const tall = label.facility && !small;
            let lift = shared ? 26 : label.vehicleId && this.close ? 12 : 0;
            while (lift <= 120 && (this.labelObstructed(x, y - lift - (tall ? 31 : 22), half)
                || placed.some(p => Math.abs(p.x - x) < p.half + half && Math.abs(p.y - y + lift) < (tall || p.tall ? 47 : 31)))) lift += 34;
            if (lift > 120 || y - lift < (tall ? 52 : 36)) {
                el.hidden = true;
                continue;
            }
            el.style.setProperty("--lift", lift + "px");
            if (label.vehicleId) el.style.setProperty("--leader-angle", Math.atan((anchor - x) / (lift + 9)) + "rad");
            el.style.zIndex = 100 - lift;
            placed.push({x, y: y - lift, half, tall});
        }
    }
}

const panels = [...document.querySelectorAll(".overlay")];
const compact = matchMedia("(max-width: 1100px), (max-height: 620px)");
function layoutPanels() {
    byId("cameraShortcuts").open = !compact.matches;
    for (const panel of panels) panel.open = !compact.matches && ["locationPanel", "miniPanel", "statusPanel"].includes(panel.id);
}
layoutPanels();
compact.addEventListener("change", layoutPanels);
for (const panel of panels) panel.addEventListener("toggle", () => {
    if (!panel.open) return;
    for (const other of panels) {
        const pair = [panel, other].every(item => ["locationPanel", "miniPanel"].includes(item.id));
        if (other !== panel && (compact.matches || (!pair && panel.parentElement === other.parentElement))) other.open = false;
    }
    byId("history").open = false;
});
document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        byId("history").open = false;
        if (compact.matches) for (const panel of panels) panel.open = false;
    }
});

function configureRun(scene, scenario, result, places) {
    for (const panel of [...panels, byId("cameraShortcuts")]) {
        panel.addEventListener("toggle", () => scene.requestRender());
    }
    document.querySelector(".left-stack").addEventListener("scroll", () => scene.requestRender());
    const depot = scenario.depotName || "Warehouse";
    const profile = result.vehicle_profiles?.[result.vehicle];
    const vehicleLabel = profile?.label ?? result.vehicles?.[0]?.label ?? result.vehicle;
    const icon = byId("fleetIcon");
    const category = profile?.category ?? ({
        truck: "truck", elf_van: "truck", elf_dropside: "truck", l300: "truck", six_wheeler: "truck",
        motorcycle: "motorcycle",
    }[result.vehicle] ?? "car");
    icon.dataset.lucide = {truck: "truck", car: "car", motorcycle: "bike"}[category];
    window.lucide?.createIcons?.();
    const names = {
        scenarioName: scenario.name, condition: scenario.condition, depot,
        strategy: result.strategy === "nearest" ? "Closest-first" : "Highest-need-first",
        fleet: `${result.fleet} × ${vehicleLabel}`,
        stock: result.stock.toLocaleString() + " packs", closures: result.blocked.length.toLocaleString(),
        duration: result.playback.duration_min.toFixed(2) + " min",
    };
    for (const [id, value] of Object.entries(names)) byId(id).textContent = value;
    byId("runDescription").textContent = scenario.description || "";
    byId("runDescription").hidden = !scenario.description?.trim();
    const fuelWarning = byId("fuelFeasibilityWarning");
    if (result.travel?.fuel_feasible === false) {
        fuelWarning.textContent = "NOT FUEL-FEASIBLE — this model run exceeds vehicle tank capacity. " +
            "Its delivery totals are not a valid completed real-world delivery.";
        fuelWarning.hidden = false;
    }
    if (result.travel) {
        for (const item of document.querySelectorAll("[data-travel]")) item.hidden = false;
        const {average_speed_kph, fuel_l} = result.travel;
        const speed = average_speed_kph === null ? "no driving" : `${average_speed_kph.toFixed(1)} km/h average`;
        byId("travelEstimate").textContent = `Terrain-aware estimate · ${speed} · ${fuel_l.toFixed(2)} L for the full run`;
        byId("travelEstimate").hidden = false;
    }
    scene.selected = result.playback.vehicles[0]?.id;
    byId("viewOrbit").disabled = !scene.selected;
    scene.routesEnabled = true;
    scene.showBlocks(result.blocked);
    for (const edge of result.blocked.slice(0, 12)) {
        const [a,b] = scene.world.edges[edge];
        const position = new THREE.Vector3(...scene.points[a]).lerp(new THREE.Vector3(...scene.points[b]), .5);
        position.y = scene.roadSurface(position.x, position.z) + 4;
        const label = scene.addLabel("⛔", position, "closure-label");
        label.closure = true;
        label.element.title = "Hypothetical closure · link " + edge;
        label.element.setAttribute("aria-label", label.element.title);
    }
    // Use only routes dispatched by Python. An inaccessible site has no path.
    const dispatched = new Set(result.playback.events.filter(e => e.type === "DEPART").map(e => e.destination_id));
    const links = [...dispatched].flatMap(id => {
        const {nodes} = result.playback.routes[id];
        return nodes.slice(1).map((node,i) => [scene.points[nodes[i]], scene.points[node]]);
    });
    scene.overlay(scene.otherRoutes, links, "#ffb65c", 24, 3);
    scene.overlay(scene.nearAlternatives, links, "#cf9754", .32, 3);
    for (const button of document.querySelectorAll("[data-camera]")) {
        button.onclick = () => scene.preset(button.dataset.camera);
    }
    byId("resetCamera").onclick = () => scene.preset("overview");
    for (const control of document.querySelectorAll("[data-layer]")) {
        const key = control.dataset.layer;
        const layer = scene[key];
        if (key !== "routes" && (!layer || (key === "scenery" && !layer.children.length))) {
            control.checked = false;
            control.disabled = true;
        }
        control.onchange = () => {
            if (key === "routes") scene.routesEnabled = control.checked;
            else layer.visible = control.checked;
            if (key === "scenery" && scene.terrainMesh) {
                scene.terrainMesh.receiveShadow = control.checked;
                scene.renderer.shadowMap.needsUpdate = true;
            }
            scene.requestRender();
        };
    }
    const bar = byId("timeline");
    bar.max = result.playback.duration_min || 1;
    const watched = byId("followVehicle");
    const locate = setupLocation(scene, places, result, depot, scenario.facilityWays);
    let currentPlayer;
    const playback = setupPlayback({
        scene, selectSimulationView: () => {},
        world: scene.world,
        onFrame(player) {
            currentPlayer = player;
            locate(player);
            bar.value = player.minute;
            let active = 0;
            for (const v of player.vehicles.values()) if (v.status !== "Available") active++;
            const count = `${active} / ${player.vehicles.size}`;
            if (byId("liveActive").textContent !== count) byId("liveActive").textContent = count;
        },
    });
    playback.showRun(result, profile?.base_speed_kph ?? VEHICLE_SPEED_KPH[result.vehicle]);
    const markSelected = () => {
        for (const [i, row] of [...byId("vehicleRows").children].entries()) {
            row.setAttribute("aria-current", String(result.playback.vehicles[i].id === scene.selected));
        }
    };
    markSelected();
    watched.addEventListener("change", () => {
        scene.selected = Number(watched.value);
        markSelected();
        locate(currentPlayer);
        if (scene.view === "vehicleOrbit") scene.preset("vehicleOrbit");
        scene.requestRender();
    });
    // Read-only diagnostics for checking the rendered models against the Python timeline.
    window.ReliefSimLiveView = () => ({
        view: scene.view, followed: scene.followed, selected: scene.selected, frames: scene.frames, moving: Boolean(scene.cameraMotion),
        sites: scene.labels.filter(label => label.facility).map(label => ({
            node: label.node, point: scene.project.toGeographic(label.position.toArray()),
        })),
        terrain: Boolean(scene.grid), imagery: Boolean(scene.context?.texture),
        camera: scene.camera.position.toArray(), calls: scene.renderer.info.render.calls,
        vehicles: [...scene.vehicles].map(([id,{model,status}]) => ({
            id, status, position: model.position.toArray(), wheels: model.userData.wheelCount,
            road: scene.roadSurface(model.position.x, model.position.z),
            screen: model.position.clone().project(scene.camera).toArray(),
        })),
    });
}

async function initializePlayback() {
    try {
        const run = window.ReliefSimSimulationState.getPreviewRun();
        if (!run) {
            status.textContent = "Run a preview from Simulation Setup to load a Python timeline in this tab.";
            return;
        }
        const {scenario, result} = run;
        status.textContent = "Loading the map and Python timeline…";
        const world = await loadWorld();
        if (result.graph_sha256 !== world.metadata.sha256["ginatilan_roads_clipped.geojson"]) {
            throw new Error("The road graph changed. Run the preview again from Simulation Setup.");
        }
        const warnings = [];
        const [terrain, places, models] = await Promise.all([
            loadLandscape(world, message => warnings.push(message), {live: true}), loadPlaces(),
            loadLocalModels(result, scenario, warnings),
        ]);
        indexFacilities(places, world, terrain?.buildings);
        liveRun.hidden = false;
        const scene = new LiveScene(world, terrain);
        scene.models = models;
        configureRun(scene, scenario, result, places);
        const source = !terrain ? "Flat map · terrain unavailable"
            : terrain.source + " 1× · " + (terrain.texture ? "Sentinel-2 2021" : "shaded relief");
        const model = result.travel ? "Terrain-aware travel uses the separate Mapzen grid." : "Flat travel model.";
        byId("sourceNote").textContent = [source, model, ...warnings].join(" ");
        byId("mapCredit").textContent = source + " · © OpenStreetMap";
        byId("emptyRun").hidden = true;
        status.textContent = result.trips ? "Python timeline ready." : "No delivery trips were dispatched.";
        if (!result.trips) {
            byId("summaryPanel").open = true;
            byId("mapEvent").textContent = status.textContent;
        }
    } catch (error) {
        liveRun.hidden = true;
        status.textContent = `Could not load the preview. ${error.message}`;
    }
}

const expand = byId("expandPlayback");
const expanded = byId("expandedPlayback");
const replay = expand.closest(".replay");
const nextPanel = replay.nextElementSibling;
if (typeof expanded.showModal === "function") {
    expand.hidden = false;
    expand.onclick = () => {
        if (expanded.open) {
            expanded.close();
            return;
        }
        expanded.append(replay);
        expanded.showModal();
        expand.textContent = "Close expanded view";
        expand.focus();
    };
    expanded.addEventListener("close", () => {
        liveRun.insertBefore(replay, nextPanel);
        expand.textContent = "Expand playback";
        expand.focus();
    });
}

initializePlayback();
