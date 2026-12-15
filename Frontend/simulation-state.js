(() => {
    const storageKey = "ginatilan-reliefsim.simulation-state";
    const runKey = "ginatilan-reliefsim.preview-run";
    const runsKey = "ginatilan-reliefsim.completed-runs";
    const updateEvent = "reliefsim:simulation-state";
    const capacityDefaults = {
        Truck: 100,
        Elf_van: 140,
        L300: 60,
        Elf_dropside: 120,
        Six_wheeler: 250,
        Hilux: 45,
        Innova: 35,
        Vios: 20,
        Car: 30,
        Motorcycle: 10,
    };
    const defaults = {
        scenarioName: "Hypothetical Interruption",
        scenarioDescription: "",
        vehicleType: "Truck",
        vehicleCount: 2,
        capacityPerVehicle: 100,
        availablePacks: 400,
        packKg: 10,
        terrainModel: true,
        strategy: "Closest-first",
        roadCondition: "Interrupted",
        selectedRoute: null,
        gisSelection: null,
    };

    function positiveInteger(value, fallback, allowZero) {
        const number = Number(value);
        const minimum = allowZero ? 0 : 1;
        return Number.isInteger(number) && number >= minimum ? number : fallback;
    }

    function normalizeSelection(value) {
        if (typeof value?.graphId !== "string") return null;
        const node = id => Number.isInteger(id) && id >= 0 ? id : null;
        const blocked = Array.isArray(value.blocked)
            ? [...new Set(value.blocked.filter(id => node(id) !== null))]
            : [];
        const label = name => typeof name === "string" ? name.trim().slice(0, 100) : "";
        const start = node(value.start);
        const depotCandidates = new Map();
        for (const item of Array.isArray(value.depotCandidates) ? value.depotCandidates : []) {
            const id = node(item?.node);
            if (id !== null && !depotCandidates.has(id)) {
                depotCandidates.set(id, {node: id, name: label(item.name)});
            }
        }
        if (start !== null && !depotCandidates.has(start)) depotCandidates.set(start, {node: start, name: ""});
        const legacyEnd = node(value.end);
        const saved = Array.isArray(value.destinations)
            ? value.destinations : legacyEnd === null ? [] : [{node: legacyEnd, demand: 800}];
        const destinations = [];
        const seen = new Set();
        for (const item of saved) {
            const id = node(item?.node);
            if (id === null || seen.has(id) || !Number.isInteger(item.demand)
                || item.demand < 0 || item.demand > 100000) continue;
            seen.add(id);
            const name = label(item.name);
            destinations.push(name ? {node: id, demand: item.demand, name} : {node: id, demand: item.demand});
        }
        return {graphId: value.graphId, start, end: destinations[0]?.node ?? null,
            depotCandidates: [...depotCandidates.values()], destinations, blocked};
    }

    function normalize(value) {
        const source = value && typeof value === "object" ? value : {};
        const vehicleType = Object.prototype.hasOwnProperty.call(capacityDefaults, source.vehicleType)
            ? source.vehicleType
            : defaults.vehicleType;
        const vehicleCount = positiveInteger(source.vehicleCount, defaults.vehicleCount, false);
        const capacityPerVehicle = positiveInteger(
            source.capacityPerVehicle,
            capacityDefaults[vehicleType],
            false,
        );
        const availablePacks = positiveInteger(source.availablePacks, defaults.availablePacks, true);
        const packKgNumber = Number(source.packKg);
        const packKg = Number.isFinite(packKgNumber) && packKgNumber >= 0.1 && packKgNumber <= 100
            ? packKgNumber : defaults.packKg;
        const strategy = ["Closest-first", "Highest-need-first"].includes(source.strategy)
            ? source.strategy
            : defaults.strategy;
        const roadCondition = ["Normal", "Interrupted", "Under Clearing"].includes(source.roadCondition)
            ? source.roadCondition
            : defaults.roadCondition;
        const selectedRoute = source.selectedRoute &&
            Number.isFinite(source.selectedRoute.distanceM) &&
            Number.isInteger(source.selectedRoute.vertices)
            ? {
                distanceM: source.selectedRoute.distanceM,
                vertices: source.selectedRoute.vertices,
            }
            : null;

        return {
            scenarioName: typeof source.scenarioName === "string"
                ? source.scenarioName
                : defaults.scenarioName,
            scenarioDescription: typeof source.scenarioDescription === "string" ? source.scenarioDescription : "",
            vehicleType,
            vehicleCount,
            capacityPerVehicle,
            fleetCapacity: capacityPerVehicle * vehicleCount,
            capacity: capacityPerVehicle * vehicleCount,
            availablePacks,
            packKg,
            strategy,
            roadCondition,
            terrainModel: source.schemaVersion >= 2
                ? source.terrainModel === true
                : defaults.terrainModel,
            schemaVersion: 2,
            selectedRoute,
            gisSelection: normalizeSelection(source.gisSelection),
        };
    }

    function copyState() {
        return {
            ...current,
            selectedRoute: current.selectedRoute ? { ...current.selectedRoute } : null,
            gisSelection: normalizeSelection(current.gisSelection),
        };
    }

    function readSavedState() {
        try {
            const stored = JSON.parse(localStorage.getItem(storageKey));
            return stored && typeof stored === "object" && !Array.isArray(stored) ? normalize(stored) : null;
        } catch (error) {
            console.error("Could not read saved ReliefSim scenario state.", error);
            return null;
        }
    }

    let current = readSavedState() ?? normalize(defaults);

    function renderBindings() {
        const values = {
            scenarioName: current.scenarioName,
            vehicleType: current.vehicleType,
            vehicleCount: current.vehicleCount,
            fleetCapacity: current.fleetCapacity,
            capacityPerVehicle: current.capacityPerVehicle,
            availablePacks: current.availablePacks,
            strategy: current.strategy,
            roadCondition: current.roadCondition,
            vehicleSummary: `${current.vehicleCount} ${current.vehicleType}${current.vehicleCount === 1 ? "" : "s"}`,
        };
        document.querySelectorAll("[data-simulation-field]").forEach(element => {
            const value = values[element.dataset.simulationField];
            if (value !== undefined) element.textContent = String(value);
        });
    }

    function emit() {
        const state = copyState();
        window.dispatchEvent(new CustomEvent(updateEvent, { detail: state }));
        renderBindings();
        return state;
    }

    function updateScenario(patch) {
        if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
            throw new TypeError("Scenario updates must be an object.");
        }

        const next = { ...current, ...patch };
        if (
            patch.vehicleType &&
            patch.vehicleType !== current.vehicleType &&
            !Object.prototype.hasOwnProperty.call(patch, "capacityPerVehicle")
        ) {
            next.capacityPerVehicle = capacityDefaults[patch.vehicleType];
        }
        current = normalize(next);

        try {
            localStorage.setItem(storageKey, JSON.stringify(current));
        } catch (error) {
            console.error("Could not persist ReliefSim scenario state.", error);
        }

        return emit();
    }

    window.addEventListener("storage", event => {
        if (event.key !== storageKey) return;
        try {
            current = event.newValue ? normalize(JSON.parse(event.newValue)) : normalize(defaults);
            emit();
        } catch (error) {
            console.error("Could not apply updated ReliefSim scenario state.", error);
        }
    });

    window.ReliefSimSimulationState = Object.freeze({
        getState: copyState,
        hasSavedSetup: () => readSavedState() !== null,
        isPersisted() {
            try {
                return localStorage.getItem(storageKey) === JSON.stringify(current);
            } catch {
                return false;
            }
        },
        getGISSelection(world) {
            const graphId = world?.metadata.sha256["ginatilan_roads_clipped.geojson"];
            const selection = current.gisSelection;
            if (!graphId || graphId !== selection?.graphId) return {
                graphId, start: null, end: null, depotCandidates: [], destinations: [], blocked: [],
            };
            const validNode = id => id !== null && id < world.nodes.length ? id : null;
            const destinations = selection.destinations.filter(site => validNode(site.node) !== null);
            return {
                graphId,
                start: validNode(selection.start),
                end: destinations[0]?.node ?? null,
                depotCandidates: selection.depotCandidates.filter(site => validNode(site.node) !== null),
                destinations,
                blocked: selection.blocked.filter(id => id < world.edges.length),
            };
        },
        savePreviewRun(run) {
            const savedRun = {...run, savedAt: new Date().toISOString()};
            sessionStorage.setItem(runKey, JSON.stringify(savedRun));
            const comparisonRecord = saved => ({
                ...saved,
                result: {
                    ...saved.result,
                    playback: {
                        version: saved.result.playback.version,
                        events: saved.result.playback.events.filter(event => event.type === "DELIVER"),
                    },
                },
            });
            const runs = [savedRun, ...this.getPreviewRuns()]
                .filter(saved => Array.isArray(saved?.result?.playback?.events))
                .slice(0, 5)
                .map(comparisonRecord);
            sessionStorage.setItem(runsKey, JSON.stringify(runs));
        },
        getPreviewRun() {
            return JSON.parse(sessionStorage.getItem(runKey));
        },
        getPreviewRuns() {
            try {
                const runs = JSON.parse(sessionStorage.getItem(runsKey) || "[]");
                return Array.isArray(runs) ? runs : [];
            } catch {
                return [];
            }
        },
        updateScenario,
        resetAll() {
            let cleared = true;
            for (const [storage, key] of [["localStorage", storageKey], ["sessionStorage", runKey], ["sessionStorage", runsKey]]) {
                try {
                    window[storage].removeItem(key);
                } catch {
                    cleared = false;
                }
            }
            current = normalize(defaults);
            emit();
            return cleared;
        },
        updateVehicleCount: vehicleCount => updateScenario({ vehicleCount }),
        updateRoadCondition: roadCondition => updateScenario({ roadCondition }),
        updateSelectedRoute: selectedRoute => updateScenario({ selectedRoute }),
        subscribe(callback) {
            if (typeof callback !== "function") {
                throw new TypeError("Scenario state subscribers must be functions.");
            }
            const listener = event => callback(event.detail);
            window.addEventListener(updateEvent, listener);
            return () => window.removeEventListener(updateEvent, listener);
        },
    });

    renderBindings();
})();
