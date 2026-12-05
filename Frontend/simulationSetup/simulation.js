document.addEventListener("DOMContentLoaded", () => {
    const stateStore = window.ReliefSimSimulationState;
    if (!stateStore) throw new Error("Simulation state integration is unavailable.");

    const scenarioNameInput = document.getElementById("scenarioName");
    const capacityInput = document.getElementById("vehicleCapacity");
    const availablePacksInput = document.getElementById("availablePacks");
    const vehicleCards = [...document.querySelectorAll(".vehicle")];
    const conditionButtons = [...document.querySelectorAll(".conditions button")];
    const strategyCards = [...document.querySelectorAll(".strategy-card")];
    const countDisplay = document.getElementById("vehicleCount");
    const state = stateStore.getState();

    let selectedVehicle = state.vehicleType;
    let vehicleCount = state.vehicleCount;
    let selectedCondition = state.roadCondition;
    let selectedStrategy = state.strategy;

    scenarioNameInput.value = state.scenarioName;
    capacityInput.value = state.capacityPerVehicle;
    availablePacksInput.value = state.availablePacks;
    countDisplay.textContent = vehicleCount;

    function selectButton(buttons, selectedButton) {
        buttons.forEach(button => {
            button.classList.toggle("selected", button === selectedButton);
        });
    }

    selectButton(
        vehicleCards,
        vehicleCards.find(card => card.dataset.vehicleType === selectedVehicle),
    );
    selectButton(
        conditionButtons,
        conditionButtons.find(button => button.dataset.roadCondition === selectedCondition),
    );
    selectButton(
        strategyCards,
        strategyCards.find(card => card.textContent.trim() === selectedStrategy),
    );

    function updateSummary() {
        const nextState = stateStore.updateScenario({
            scenarioName: scenarioNameInput.value,
            vehicleType: selectedVehicle,
            vehicleCount,
            capacityPerVehicle: Number(capacityInput.value),
            availablePacks: Number(availablePacksInput.value),
            strategy: selectedStrategy,
            roadCondition: selectedCondition,
        });

        document.getElementById("summaryScenarioName").textContent =
            nextState.scenarioName.trim() || "Untitled scenario";
        document.getElementById("summaryVehicles").textContent =
            `${vehicleCount} ${selectedVehicle}${vehicleCount === 1 ? "" : "s"}`;
        document.getElementById("summaryCapacity").textContent =
            `${nextState.capacityPerVehicle} packs each`;
        const selectedConditionButton = conditionButtons.find(
            button => button.dataset.roadCondition === selectedCondition,
        );
        document.getElementById("summaryCondition").textContent =
            selectedConditionButton.textContent.trim();
        document.getElementById("summaryStrategy").textContent = selectedStrategy;
    }

    vehicleCards.forEach(card => {
        card.addEventListener("click", () => {
            selectedVehicle = card.dataset.vehicleType;
            selectButton(vehicleCards, card);
            const nextState = stateStore.updateScenario({ vehicleType: selectedVehicle });
            capacityInput.value = nextState.capacityPerVehicle;
            updateSummary();
        });
    });

    document.getElementById("plus").addEventListener("click", () => {
        vehicleCount++;
        countDisplay.textContent = vehicleCount;
        updateSummary();
    });

    document.getElementById("minus").addEventListener("click", () => {
        vehicleCount = Math.max(1, vehicleCount - 1);
        countDisplay.textContent = vehicleCount;
        updateSummary();
    });

    conditionButtons.forEach(button => {
        button.addEventListener("click", () => {
            selectedCondition = button.dataset.roadCondition;
            selectButton(conditionButtons, button);
            updateSummary();
        });
    });

    strategyCards.forEach(card => {
        card.addEventListener("click", () => {
            selectedStrategy = card.textContent.trim();
            selectButton(strategyCards, card);
            updateSummary();
        });
    });

    [
        scenarioNameInput,
        capacityInput,
        availablePacksInput,
    ].forEach(input => input.addEventListener("input", updateSummary));

    updateSummary();

    document.querySelector(".continue").addEventListener("click", () => {
        if (scenarioNameInput.value.trim() === "") {
            alert("Please enter a scenario name first.");
            return;
        }

        window.location.href = "../GIS/gis.html";
    });
});
