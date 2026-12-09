(() => {
    const storageKey = "ginatilan-reliefsim.simulation-state";
    const updateEvent = "reliefsim:simulation-state";
    const capacityDefaults = {
        Truck: 100,
        Car: 30,
        Motorcycle: 10,
    };
    const defaults = {
        scenarioName: "Hypothetical Interruption",
        vehicleType: "Truck",
        vehicleCount: 2,
        capacityPerVehicle: 100,
        availablePacks: 400,
        strategy: "Closest-first",
        roadCondition: "Interrupted",
        selectedRoute: null,
    };

    function positiveInteger(value, fallback, allowZero) {
        const number = Number(value);
        const minimum = allowZero ? 0 : 1;
        return Number.isInteger(number) && number >= minimum ? number : fallback;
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
            vehicleType,
            vehicleCount,
            capacityPerVehicle,
            fleetCapacity: capacityPerVehicle * vehicleCount,
            capacity: capacityPerVehicle * vehicleCount,
            availablePacks,
            strategy,
            roadCondition,
            selectedRoute,
        };
    }

    function copyState() {
        return {
            ...current,
            selectedRoute: current.selectedRoute ? { ...current.selectedRoute } : null,
        };
    }

    function readState() {
        try {
            const stored = localStorage.getItem(storageKey);
            return stored ? normalize(JSON.parse(stored)) : normalize(defaults);
        } catch (error) {
            console.error("Could not read saved ReliefSim scenario state.", error);
            return normalize(defaults);
        }
    }

    let current = readState();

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
        updateScenario,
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
