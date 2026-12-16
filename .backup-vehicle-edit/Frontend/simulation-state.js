(() => {
    const storageKey = "ginatilan-reliefsim.simulation-state";
    const runKey = "ginatilan-reliefsim.preview-run";
    const runsKey = "ginatilan-reliefsim.completed-runs";
    const updateEvent = "reliefsim:simulation-state";
    const predefinedProfiles = {
        Truck: {label: "Truck", capacityPacks: 100, speedKph: 25,
            fuelLPer100Km: 28, icon: "truck", category: "truck"},
        Car: {label: "Car", capacityPacks: 30, speedKph: 35,
            fuelLPer100Km: 9, icon: "car", category: "car"},
        Motorcycle: {label: "Motorcycle", capacityPacks: 10, speedKph: 30,
            fuelLPer100Km: 3, icon: "bike", category: "motorcycle"},
        Elf_van: {label: "Isuzu Elf Closed Van", capacityPacks: 140, speedKph: 40,
            fuelLPer100Km: 15, icon: "truck", category: "truck"},
        Elf_dropside: {label: "Isuzu Elf Dropside", capacityPacks: 120, speedKph: 40,
            fuelLPer100Km: 16, icon: "truck", category: "truck"},
        Six_wheeler: {label: "Isuzu 6-Wheeler Cargo Truck", capacityPacks: 250, speedKph: 35,
            fuelLPer100Km: 23, icon: "truck", category: "truck"},
        L300: {label: "Mitsubishi L300 FB", capacityPacks: 60, speedKph: 45,
            fuelLPer100Km: 10.5, icon: "truck", category: "truck"},
        Hilux: {label: "Toyota Hilux Pickup", capacityPacks: 45, speedKph: 50,
            fuelLPer100Km: 9.5, icon: "car", category: "car"},
        Innova: {label: "Toyota Innova", capacityPacks: 35, speedKph: 50,
            fuelLPer100Km: 8.5, icon: "car", category: "car"},
        Vios: {label: "Toyota Vios", capacityPacks: 20, speedKph: 50,
            fuelLPer100Km: 7.5, icon: "car", category: "car"},
    };
    const customCategories = {
        Custom_truck: "truck",
        Custom_car: "car",
        Custom_motorcycle: "motorcycle",
    };
    const customSpecDefaults = {
        truck: {payloadKg: 1000, speedKph: 25, fuelLPer100Km: 28},
        car: {payloadKg: 300, speedKph: 35, fuelLPer100Km: 9},
        motorcycle: {payloadKg: 100, speedKph: 30, fuelLPer100Km: 3},
    };
    const customLabels = {
        truck: "Custom Truck",
        car: "Custom Car",
        motorcycle: "Custom Motorcycle",
    };
    const customIcons = {truck: "truck", car: "car", motorcycle: "bike"};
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
        customVehicleSpecs: customSpecDefaults,
    };

    function positiveInteger(value, fallback, allowZero) {
        const number = Number(value);
        const minimum = allowZero ? 0 : 1;
        return Number.isInteger(number) && number >= minimum ? number : fallback;
    }

    function positiveNumber(value, fallback, minimum, maximum) {
        const number = Number(value);
        return Number.isFinite(number) && number >= minimum && number <= maximum ? number : fallback;
    }

    function normalizeCustomSpecs(source) {
        const input = source && typeof source === "object" ? source : {};
        return Object.fromEntries(Object.entries(customSpecDefaults).map(([category, defaults]) => {
            const spec = input[category] && typeof input[category] === "object" ? input[category] : {};
            return [category, {
                payloadKg: positiveNumber(spec.payloadKg, defaults.payloadKg, 0.1, 100000),
                speedKph: positiveNumber(spec.speedKph, defaults.speedKph, 1, 150),
                fuelLPer100Km: positiveNumber(spec.fuelLPer100Km, defaults.fuelLPer100Km, 0.1, 100),
            }];
        }));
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
        const vehicleType = Object.hasOwn(predefinedProfiles, source.vehicleType)
            || Object.hasOwn(customCategories, source.vehicleType) ? source.vehicleType : defaults.vehicleType;
        const vehicleCount = Math.min(10, positiveInteger(source.vehicleCount, defaults.vehicleCount, false));
        const availablePacks = positiveInteger(source.availablePacks, defaults.availablePacks, true);
        const packKgNumber = Number(source.packKg);
        const packKg = Number.isFinite(packKgNumber) && packKgNumber >= 0.1 && packKgNumber <= 100
            ? packKgNumber : defaults.packKg;
        const customVehicleSpecs = normalizeCustomSpecs(source.customVehicleSpecs);
        const {capacityPacks: capacityPerVehicle} = getVehicleProfile({vehicleType, customVehicleSpecs, packKg});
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
            customVehicleSpecs,
            fleetCapacity: capacityPerVehicle * vehicleCount,
            capacity: capacityPerVehicle * vehicleCount,
            availablePacks,
            packKg,
            strategy,
            roadCondition,
            terrainModel: source.schemaVersion >= 2
                ? source.terrainModel === true
                : defaults.terrainModel,
            schemaVersion: 3,
            selectedRoute,
            gisSelection: normalizeSelection(source.gisSelection),
        };
    }

    function copyState() {
        return {
            ...current,
            customVehicleSpecs: normalizeCustomSpecs(current.customVehicleSpecs),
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
        const profile = getVehicleProfile(current);
        const values = {
            scenarioName: current.scenarioName,
            vehicleType: current.vehicleType,
            vehicleCount: current.vehicleCount,
            fleetCapacity: current.fleetCapacity,
            capacityPerVehicle: current.capacityPerVehicle,
            availablePacks: current.availablePacks,
            strategy: current.strategy,
            roadCondition: current.roadCondition,
            vehicleSummary: `${current.vehicleCount} ${profile.label}${current.vehicleCount === 1 ? "" : "s"}`,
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

    function wholePacks(payloadKg, packKg) {
        // Align decimal places before dividing so exact multiples such as 2.1 / 0.3 stay exact.
        const [payload, pack] = [payloadKg, packKg].map(kg => String(kg).split("."));
        const places = Math.max(payload[1]?.length ?? 0, pack[1]?.length ?? 0);
        const units = ([whole, fraction = ""]) => BigInt(whole + fraction.padEnd(places, "0"));
        return Number(units(payload) / units(pack));
    }

    function getVehicleProfile(state = current) {
        const profile = predefinedProfiles[state.vehicleType];
        if (profile) return {
            label: profile.label,
            capacityPacks: profile.capacityPacks,
            speedKph: profile.speedKph,
            fuelLPer100Km: profile.fuelLPer100Km,
            icon: profile.icon,
            category: profile.category,
            custom: false,
        };
        const category = customCategories[state.vehicleType];
        const spec = state.customVehicleSpecs[category];
        return {
            label: customLabels[category],
            capacityPacks: wholePacks(spec.payloadKg, state.packKg),
            payloadKg: spec.payloadKg,
            speedKph: spec.speedKph,
            fuelLPer100Km: spec.fuelLPer100Km,
            icon: customIcons[category],
            category,
            custom: true,
        };
    }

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
        getVehicleProfile,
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
