import {polygons, projection} from "../../web/geo.mjs";

const assets = new URL("../../assets/gis/", import.meta.url);

export function createRoutePreview(world, {start, destinations, blocked}) {
    const canvas = document.getElementById("routeMap");
    const ctx = canvas.getContext("2d");
    const zoomIn = document.getElementById("zoomIn");
    const zoomOut = document.getElementById("zoomOut");
    const {toLocal} = projection(world.metadata.origin);
    const lightTheme = document.documentElement.dataset.theme === "light";
    const styles = getComputedStyle(document.documentElement);
    const accent = styles.getPropertyValue("--color-accent-bright").trim() || "#20e6c3";
    const routeAccent = styles.getPropertyValue("--color-scene-route").trim() || accent;
    const colors = lightTheme
        ? {road: "#758c83", boundary: "#52866c", route: "#087f70", closure: "#c8432b", warehouse: "#087f70", receiver: "#ad4963"}
        : {road: "#ced9ca", boundary: "#85bd78", route: routeAccent, closure: "#ff8b65", warehouse: accent, receiver: "#fba0b6"};
    const points = world.nodes.map(toLocalPoint);
    const boundary = world.boundary.features.flatMap(feature =>
        polygons(feature.geometry).flatMap(polygon => polygon.map(ring => ring.map(toLocalPoint))));
    const bounds = world.metadata.bounds;
    const extent = [
        toLocalPoint([bounds.west, bounds.north]),
        toLocalPoint([bounds.east, bounds.south]),
        ...boundary.flat(),
    ];
    const xs = extent.map(([x]) => x);
    const ys = extent.map(([, y]) => y);
    const west = Math.min(...xs), east = Math.max(...xs);
    const north = Math.min(...ys), south = Math.max(...ys);
    const roads = new Path2D();
    const trunkRoads = new Path2D();
    const closures = new Path2D();
    let route = new Path2D();
    let zoom = 1;
    let imagery;

    function toLocalPoint(coordinates) {
        const [x, , y] = toLocal(coordinates);
        return [x, y];
    }

    function trace(path, coordinates) {
        if (coordinates.length === 0) return;
        path.moveTo(...coordinates[0]);
        for (const point of coordinates.slice(1)) path.lineTo(...point);
    }

    function addEdge(path, edge) {
        trace(path, [points[edge[0]], points[edge[1]]]);
    }

    for (const edge of world.edges) addEdge(edge[3] === "trunk" ? trunkRoads : roads, edge);
    for (const id of blocked) addEdge(closures, world.edges[id]);
    const outline = new Path2D();
    for (const ring of boundary) {
        trace(outline, ring);
        outline.closePath();
    }

    function draw() {
        const {clientWidth: width, clientHeight: height} = canvas;
        if (!width || !height) return;
        const dpr = devicePixelRatio;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const scale = Math.min((width - 28) / (east - west), (height - 24) / (south - north)) * zoom;
        ctx.setTransform(dpr * scale, 0, 0, dpr * scale,
            (width - (west + east) * scale) * dpr / 2,
            (height - (north + south) * scale) * dpr / 2);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";

        function stroke(path, color, pixels) {
            ctx.strokeStyle = color;
            ctx.lineWidth = pixels / scale;
            ctx.stroke(path);
        }

        ctx.fillStyle = lightTheme ? "#e2ece4" : "#133e30";
        ctx.fill(outline, "evenodd");
        if (imagery) {
            ctx.save();
            ctx.clip(outline, "evenodd");
            ctx.globalAlpha = .76;
            ctx.drawImage(imagery.image, ...imagery.extent);
            ctx.restore();
        }
        stroke(outline, colors.boundary, 1.2);
        stroke(roads, colors.road + "a6", .85);
        stroke(trunkRoads, colors.road, 1.65);
        stroke(route, lightTheme ? "#ffffff" : "#062c35", 5);
        stroke(route, colors.route, 2.8);
        stroke(closures, colors.closure, 3.3);

        function marker(id, label, color) {
            if (id === null) return;
            const [x, y] = points[id];
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(1 / scale, 1 / scale);
            ctx.beginPath();
            ctx.arc(0, 0, 8, 0, 2 * Math.PI);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = lightTheme ? "#ffffff" : "#071b24";
            ctx.stroke();
            ctx.fillStyle = lightTheme ? "#ffffff" : "#071b24";
            ctx.font = "bold 10px Segoe UI, Arial, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(label, 0, .5);
            ctx.restore();
        }

        marker(start, "W", colors.warehouse);
        destinations.forEach((site, index) => marker(site.node, String(index + 1), colors.receiver));
    }

    function setZoom(value) {
        zoom = Math.min(3, Math.max(1, value));
        zoomIn.disabled = zoom === 3;
        zoomOut.disabled = zoom === 1;
        draw();
    }

    new ResizeObserver(draw).observe(canvas);
    zoomIn.addEventListener("click", () => setZoom(zoom * 1.4));
    zoomOut.addEventListener("click", () => setZoom(zoom / 1.4));
    setZoom(1);

    async function loadImagery() {
        const response = await fetch(new URL("imagery.json", assets));
        if (!response.ok) return;
        const metadata = await response.json();
        const image = new Image();
        image.src = new URL(metadata.file, assets);
        await image.decode();
        const {west, north, east, south} = metadata.bounds;
        const [x, y] = toLocalPoint([west, north]);
        const [right, bottom] = toLocalPoint([east, south]);
        imagery = {image, extent: [x, y, right - x, bottom - y]};
        document.getElementById("mapCredit").hidden = false;
        draw();
    }

    loadImagery().catch(() => {
        // The boundary and road graph remain available when imagery cannot load.
    });

    return {
        showRoutes(paths) {
            route = new Path2D();
            for (const nodes of paths) trace(route, nodes.map(id => points[id]));
            draw();
        },
    };
}
