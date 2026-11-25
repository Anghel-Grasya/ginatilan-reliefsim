const $ = id => document.getElementById(id);
function log(text) {
  const row = document.createElement('div');
  row.textContent = `${new Date().toLocaleTimeString()}: ${text}`;
  $('log').prepend(row);
}
$('runPython').onclick = async () => {
  const origin = window.ReliefSimState?.();
  if (!origin || origin.start === null) {
    $('pythonStatus').textContent = 'Select an illustrative warehouse on a road first.';
    return;
  }
  const payload = {
    start: origin.start, end: origin.end, blocked: origin.blocks,
    vehicle: $('vehicle').value, strategy: $('strategy').value,
    stock: Number($('stock').value), demand: Number($('demand').value), fleet: Number($('fleet').value),
  };
  $('runPython').disabled = true;
  $('pythonStatus').textContent = 'Running Python discrete-event simulation…';
  try {
    const response = await fetch('/api/simulate', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
    });
    const output = await response.json();
    if (!response.ok) throw new Error(output.error || 'Request failed');
    if (origin.revision !== window.ReliefSimState().revision) return;
    $('pythonStatus').textContent = `Python completed: ${output.destinations.length} synthetic destinations; ${output.unmet} packs unmet. No vehicle playback in milestone 2.`;
    $('pyDeliveries').textContent = `${output.delivered} packs / ${output.trips} trips`;
    $('pyMakespan').textContent = `${output.makespan_min} min`;
    log(`PYTHON DES: ${output.delivered} delivered, ${output.unmet} unmet, ${output.trips} trips, ${output.blocked_links} blocked links.`);
    for (const event of output.events.slice(-12)) {
      log(`[t=${event.minute} min] Vehicle ${event.vehicle} ${event.type} ${event.quantity} packs → ${event.destination}`);
    }
  } catch (error) {
    if (origin.revision !== window.ReliefSimState().revision) return;
    $('pythonStatus').textContent = `Python error: ${error.message}`;
    log($('pythonStatus').textContent);
  } finally {
    $('runPython').disabled = false;
  }
};
