async function request(url, payload) {
  const response = await fetch(url, payload === undefined ? {} : {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
export const loadWorld = () => request('/api/world');
export const routeFromPython = payload => request('/api/route', payload);
export const simulateFromPython = payload => request('/api/simulate', payload);
export const loadReference = payload => request('/api/lgu', payload);
