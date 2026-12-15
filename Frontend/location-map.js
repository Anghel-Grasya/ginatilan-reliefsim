import { LOCATIONS, PLACEHOLDER_ROADS } from "./locations.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const format = value => Number(value || 0).toLocaleString();
const depot = LOCATIONS.find(location => location.type === "depot");

document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-location-count]").forEach(node => {
        node.textContent = String(LOCATIONS.filter(item => item.type === "receiving_center").length);
    });
    document.querySelectorAll("[data-location-map]").forEach(initLocationMap);
});

function initLocationMap(root) {
    const mapNode = root.querySelector(".location-map-canvas");
    const panel = root.querySelector(".location-details");
    const heading = root.querySelector(".location-detail-heading");
    const content = root.querySelector(".location-detail-content");
    const close = root.querySelector(".location-detail-close");
    const list = root.querySelector(".location-picker-list");
    if (!mapNode || !panel || !window.L) return;

    const map = L.map(mapNode, { scrollWheelZoom: false, zoomControl: true }).setView([9.578, 123.318], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }).addTo(map);
    PLACEHOLDER_ROADS.forEach(line => L.polyline(line, {color: "#15c6ad", weight: 3, opacity: .75, dashArray: "7 6"}).addTo(map));
    const markers = new Map();
    let selectedId = null;
    let route = null;

    const icons = {
        depot: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 13 16 5l12 8v14H4z"/><path d="M10 27v-9h12v9M10 12h12"/></svg>`,
        receiving_center: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 29s10-9.4 10-17A10 10 0 1 0 6 12c0 7.6 10 17 10 17Z"/><path d="m10 14 6-5 6 5v6h-4v-4h-4v4h-4z"/></svg>`
    };
    const makeIcon = (location, active = false) => L.divIcon({
        className: `facility-marker-shell ${active ? "is-selected" : ""} ${location.type}`,
        html: `<span class="facility-marker">${icons[location.type]}</span>`,
        iconSize: active ? [46, 46] : [38, 38], iconAnchor: active ? [23, 23] : [19, 19]
    });
    LOCATIONS.forEach(location => {
        const marker = L.marker([location.lat, location.lng], {
            icon: makeIcon(location), title: location.name, alt: `${location.type === "depot" ? "Depot" : "Receiving Center"}: ${location.name}`,
            keyboard: true, riseOnHover: true
        }).addTo(map);
        marker.bindTooltip(`${esc(location.name)} · ${location.type === "depot" ? "Depot" : "Receiving Center"}`, { direction: "top", offset: [0, -16] });
        marker.on("click", () => select(location.id, "marker"));
        marker.on("keypress", event => { if (event.originalEvent?.key === "Enter" || event.originalEvent?.key === " ") select(location.id, "marker"); });
        markers.set(location.id, marker);
    });

    function syncHash(id, replace = false) {
        const base = `${location.pathname}${location.search}`;
        const hash = id ? `#location=${encodeURIComponent(id)}` : "";
        history[replace ? "replaceState" : "pushState"]({ locationId: id }, "", `${base}${hash}`);
    }
    function updateMarkerStyles() {
        LOCATIONS.forEach(location => markers.get(location.id).setIcon(makeIcon(location, selectedId === location.id)));
        list.querySelectorAll("[data-location-id]").forEach(button => {
            button.setAttribute("aria-pressed", String(button.dataset.locationId === selectedId));
        });
    }
    function render(location) {
        heading.textContent = location.name;
        const isDepot = location.type === "depot";
        const inaccessible = location.status === "Inaccessible";
        const travel = isDepot ? "Depot" : `${location.distance_from_depot_km} km · ${location.estimated_travel_time_min} min`;
        const supply = isDepot
            ? `<div class="detail-stats"><div><dt>In stock</dt><dd>${format(location.total_packs_in_stock)} packs</dd></div><div><dt>Dispatched</dt><dd>${format(location.packs_dispatched)} packs</dd></div><div><dt>Remaining</dt><dd>${format(location.packs_remaining)} packs</dd></div><div><dt>Storage capacity</dt><dd>${format(location.capacity)} packs</dd></div><div><dt>Vehicles available</dt><dd>${format(location.vehicles_available)}</dd></div></div><h3>Receiving centers served</h3><ul>${location.serves.map(id => `<li>${esc(LOCATIONS.find(item => item.id === id)?.name || id)}</li>`).join("")}</ul>`
            : `<div><div class="detail-progress-label"><span>Packs delivered</span><strong>${format(location.packs_delivered)} / ${format(location.packs_needed)}</strong></div><div class="detail-progress" role="img" aria-label="${format(location.packs_delivered)} of ${format(location.packs_needed)} packs delivered"><span style="width:${location.packs_needed ? Math.min(100, location.packs_delivered / location.packs_needed * 100) : 0}%"></span></div><p>Capacity: ${format(location.capacity)} packs</p></div>`;
        const assigned = (location.assigned_vehicles || []).map(name => `<li>${esc(name)}</li>`).join("") || "<li>None assigned</li>";
        content.innerHTML = `<div class="detail-badges"><span class="facility-type">${isDepot ? "Depot" : "Receiving Center"}</span><span class="facility-status status-${location.status.toLowerCase().replaceAll(" ", "-")}">${esc(location.status)}</span><span class="mock-tag">Mock data</span></div>
            <section><h3>Location</h3><dl class="detail-list"><div><dt>Barangay</dt><dd>${esc(location.barangay)}</dd></div><div><dt>Coordinates</dt><dd>${Number(location.lat).toFixed(5)}, ${Number(location.lng).toFixed(5)}</dd></div><div><dt>${isDepot ? "Facility" : "Distance from depot"}</dt><dd>${travel}</dd></div>${!isDepot ? `<div><dt>Estimated travel</dt><dd>${location.estimated_travel_time_min} min</dd></div>` : ""}</dl></section>
            <section><h3>Relief supply</h3>${supply}${!isDepot ? `<p>Households served: <strong>${format(location.households_served)}</strong></p>` : ""}</section>
            ${isDepot ? "" : `<section><h3>Assigned vehicles</h3><ul>${assigned}</ul></section>`}
            <section><h3>Contact</h3><p>${esc(location.contact_person)}<br><a href="tel:${esc(location.contact_number)}">${esc(location.contact_number)}</a></p></section>
            <section class="location-notes ${inaccessible ? "is-warning" : ""}"><h3>${inaccessible ? "Access warning" : "Notes"}</h3><p>${esc(location.notes)}</p></section>
            <div class="location-actions"><button type="button" data-action="zoom">Zoom to location</button><button type="button" data-action="route">Show route from depot</button><a class="location-use" href="/Frontend/simulationSetup/simulation.html?locationId=${encodeURIComponent(location.id)}">Use in simulation</a></div>`;
        content.querySelector('[data-action="zoom"]').onclick = () => map.flyTo([location.lat, location.lng], Math.max(map.getZoom(), 15));
        content.querySelector('[data-action="route"]').onclick = () => {
            if (route) map.removeLayer(route);
            route = L.polyline([[depot.lat, depot.lng], [location.lat, location.lng]], {color: "#17c9ae", weight: 4, dashArray: "8 7"}).addTo(map);
            map.fitBounds(route.getBounds(), {padding: [35, 35]});
        };
    }
    function select(id, source = "list", updateUrl = true) {
        const location = LOCATIONS.find(item => item.id === id);
        if (!location) return;
        const opening = !selectedId;
        if (route && selectedId !== id) { map.removeLayer(route); route = null; }
        selectedId = id;
        root.classList.add("has-selection");
        panel.setAttribute("aria-hidden", "false");
        panel.inert = false;
        updateMarkerStyles();
        render(location);
        if (updateUrl) syncHash(id);
        map.invalidateSize({pan: false});
        window.setTimeout(() => {
            map.invalidateSize({pan: false});
            map.panTo([location.lat, location.lng], {animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches});
        }, 210);
        if (opening) heading.focus({preventScroll: true});
        if (source === "list") markers.get(id).getElement()?.setAttribute("aria-label", `${location.name}, selected`);
    }
    function deselect(updateUrl = true, restoreFocus = true) {
        if (!selectedId) return;
        const previous = selectedId;
        selectedId = null;
        root.classList.remove("has-selection");
        panel.setAttribute("aria-hidden", "true");
        panel.inert = true;
        updateMarkerStyles();
        if (route) { map.removeLayer(route); route = null; }
        if (updateUrl) syncHash(null);
        map.invalidateSize({pan: false});
        window.setTimeout(() => map.invalidateSize({pan: false}), 210);
        if (restoreFocus) (markers.get(previous).getElement() || list.querySelector(`[data-location-id="${CSS.escape(previous)}"]`))?.focus();
    }

    LOCATIONS.forEach(location => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "location-picker-item";
        item.dataset.locationId = location.id;
        item.setAttribute("aria-pressed", "false");
        item.textContent = `${location.name} · ${location.type === "depot" ? "Depot" : "Receiving Center"}`;
        item.addEventListener("click", () => select(location.id, "list"));
        list.append(item);
    });
    close.addEventListener("click", () => deselect());
    map.on("click", event => { if (!event.originalEvent?.defaultPrevented && selectedId) deselect(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && selectedId) { event.preventDefault(); deselect(); } });
    window.addEventListener("hashchange", () => {
        const id = new URLSearchParams(location.hash.slice(1)).get("location");
        if (id && id !== selectedId) select(id, "hash", false);
        else if (!id && selectedId) deselect(false, false);
    });
    const initialId = new URLSearchParams(location.hash.slice(1)).get("location");
    if (LOCATIONS.some(item => item.id === initialId)) select(initialId, "hash", false);
    const resizeObserver = new ResizeObserver(() => map.invalidateSize({pan: false}));
    resizeObserver.observe(root);
    window.addEventListener("pagehide", () => resizeObserver.disconnect(), {once: true});
    setTimeout(() => map.invalidateSize({pan: false}), 0);
}
