document.addEventListener("DOMContentLoaded", () => {
    const stateStore = window.ReliefSimSimulationState;
    if (!stateStore) throw new Error("Simulation state integration is unavailable.");

    const routeSummary = document.getElementById("routeSummary");

    function renderRoute(state) {
        const route = state.selectedRoute;
        routeSummary.textContent = route
            ? `GIS route selected · ${(route.distanceM / 1000).toFixed(2)} km · ${route.vertices} road vertices.`
            : "No GIS route selected yet. Open GIS Road Network to choose a route.";
    }

    renderRoute(stateStore.getState());
    stateStore.subscribe(renderRoute);
});
