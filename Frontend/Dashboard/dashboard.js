const stateStore = window.ReliefSimSimulationState;

document.addEventListener("DOMContentLoaded", () => {
    if (window.lucide) window.lucide.createIcons();

    const loadScenario = document.getElementById("loadScenarioBtn");
    if (loadScenario) {
        loadScenario.addEventListener("click", () => {
            window.location.href = "../simulationSetup/simulation.html";
        });
    }

    renderDashboard();
});

function dashboardRuns() {
    return (stateStore?.getPreviewRuns?.() || []).map((run, index) => {
        const result = run?.result || {};
        const savedAt = run?.savedAt || null;
        return {
            id: `run-${index + 1}`,
            scenario: run?.scenario?.name || "Unnamed scenario",
            strategy: result.strategy === "nearest" ? "Closest-first" : result.strategy === "priority" ? "Highest-need-first" : result.strategy || "—",
            date: savedAt,
            dateLabel: savedAt ? formatDate(savedAt) : "—",
            deliverySeconds: Number.isFinite(result.delivery_completed_min) ? result.delivery_completed_min * 60 : null,
            deliveryTime: Number.isFinite(result.delivery_completed_min) ? formatDuration(result.delivery_completed_min * 60) : "—",
            distanceKm: Number.isFinite(result.distance_driven_m) ? result.distance_driven_m / 1000 : null,
            packsDelivered: Number.isFinite(result.delivered) ? result.delivered : 0,
            status: "Completed",
            result,
        };
    }).sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

function renderDashboard() {
    const rows = dashboardRuns();
    const completed = rows.filter((run) => run.status === "Completed");
    const last = completed[0] || rows[0];
    const best = completed.reduce((winner, run) => !winner || run.packsDelivered > winner.packsDelivered ||
        (run.packsDelivered === winner.packsDelivered && run.deliverySeconds < winner.deliverySeconds) ? run : winner, null);
    const state = stateStore?.getState?.() || {};

    setText("runCount", String(rows.length));
    setText("runCountNote", completed.length ? `${completed.length} completed` : "No runs yet");
    setText("lastRunName", last?.scenario || "No simulations yet");
    setText("lastRunStrategy", last?.strategy || "—");
    setText("lastRunPacks", last ? `${last.packsDelivered.toLocaleString()} packs` : "—");
    setText("lastRunTime", last?.deliveryTime || "—");
    setText("lastRunStatus", last?.status || "No runs");
    setText("bestScenario", best ? `${best.scenario} · ${best.packsDelivered} packs` : "No completed runs");

    const timed = completed.filter((run) => Number.isFinite(run.deliverySeconds));
    const average = timed.length ? timed.reduce((sum, run) => sum + run.deliverySeconds, 0) / timed.length : null;
    setText("averageTime", average === null ? "No completed runs" : formatDuration(average));
    setText("relativeLastRun", last ? relativeTime(last.date) : "No runs yet");

    setText("vehicleCount", Number.isInteger(state.vehicleCount) ? String(state.vehicleCount) : "Not set");
    setText("vehicleSummary", state.vehicleCount && state.vehicleType
        ? `${state.vehicleCount} ${state.vehicleType}${state.vehicleCount === 1 ? "" : "s"} in current setup`
        : "Current setup");
    setText("resourceCount", Number.isInteger(state.availablePacks) ? String(state.availablePacks) : "Not set");
    const receivingCenters = Array.isArray(last?.result?.destinations) ? last.result.destinations.length : 0;
    setText("centerCount", String(receivingCenters));
    setText("centerCountDetail", last ? "From most recent Python run" : "No completed run in this session");

    const totalSupply = Number.isFinite(last?.result?.demand) ? last.result.demand : (state.availablePacks || 0);
    const allocated = Number.isFinite(last?.result?.delivered) ? last.result.delivered : 0;
    const progress = document.getElementById("resourceProgress");
    if (progress) progress.style.width = `${totalSupply ? Math.max(0, Math.min(100, allocated / totalSupply * 100)) : 0}%`;
    const progressTrack = document.querySelector(".resource-progress");
    progressTrack?.setAttribute("aria-label", `${allocated} of ${totalSupply} packs allocated`);
    setText("resourceCaption", `${allocated} allocated · ${Math.max(0, totalSupply - allocated)} remaining`);

    const alert = document.getElementById("scenarioAlert");
    const blocked = last?.result?.blocked?.length || 0;
    if (alert) {
        alert.hidden = !last || !blocked;
        const message = alert.querySelector("p");
        if (message) message.innerHTML = `Road closure active in <b>${escapeHtml(last?.scenario || "the latest")}</b> scenario. Check alternate routes before rerunning.`;
    }

    const loadScenario = document.getElementById("loadScenarioBtn");
    if (loadScenario) loadScenario.hidden = !stateStore?.hasSavedSetup?.();

    const tbody = document.getElementById("simulationRows");
    const emptyState = document.getElementById("emptySimulations");
    const tableWrap = document.getElementById("simulationTableWrap");
    if (!tbody || !emptyState || !tableWrap) return;
    tbody.replaceChildren();
    emptyState.hidden = rows.length !== 0;
    tableWrap.hidden = rows.length === 0;
    rows.forEach((run) => {
        const row = document.createElement("tr");
        const destination = "../results.html";
        row.tabIndex = 0;
        row.setAttribute("role", "link");
        row.setAttribute("aria-label", `${run.scenario}, ${run.status}. Open results`);
        row.dataset.destination = destination;
        const cells = [run.scenario, run.strategy, run.dateLabel, run.deliveryTime,
            run.distanceKm === null ? "—" : `${run.distanceKm.toFixed(1)} km`, `${run.packsDelivered.toLocaleString()}`];
        cells.forEach((value) => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.append(cell);
        });
        const status = document.createElement("td");
        const badge = document.createElement("span");
        badge.className = `status-badge ${run.status.toLowerCase()}`;
        badge.textContent = run.status;
        status.append(badge);
        row.append(status);
        row.append(document.createElement("td"));
        row.addEventListener("click", () => { window.location.href = destination; });
        row.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                window.location.href = destination;
            }
        });
        tbody.append(row);
    });
}

function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-PH", {
        month: "short", day: "numeric", year: "numeric",
    }).format(date);
}

function setText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
}

function formatDuration(seconds) {
    const rounded = Math.round(seconds);
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const remainingSeconds = rounded % 60;
    return hours ? `${hours}h ${minutes}m` : `${minutes}m ${String(remainingSeconds).padStart(2, "0")}s`;
}

function relativeTime(dateValue) {
    if (!dateValue) return "—";
    const timestamp = new Date(dateValue).getTime();
    if (Number.isNaN(timestamp)) return "—";
    const days = Math.floor((Date.now() - timestamp) / 86400000);
    if (days <= 0) return "Today";
    if (days === 1) return "1 day ago";
    if (days < 7) return `${days} days ago`;
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? "1 week ago" : `${weeks} weeks ago`;
}

stateStore?.subscribe?.(renderDashboard);
window.addEventListener("reliefsim:simulation-reset", renderDashboard);

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
