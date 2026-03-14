const API_BASE = "";

/* ================= GENERIC ================= */
async function apiGet(url) {
  const res = await fetch(API_BASE + url);
  if (!res.ok) throw new Error("API error");
  return res.json();
}

async function apiPost(url, data) {
  const res = await fetch(API_BASE + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("API error");
  return res.json();
}

async function apiPut(url, data) {
  const res = await fetch(API_BASE + url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("API error");
  return res.json();
}

async function apiDelete(url) {
  const res = await fetch(API_BASE + url, { method: "DELETE" });
  if (!res.ok) throw new Error("API error");
  return res.json();
}

/* ================= DOMAIN APIs ================= */
const APIService = {
  /* STORE */
  getStores: () => apiGet("/stores"),

  /* MAINTENANCE */
  getMaintenancePlans: () => apiGet("/maintenance/plans"),

  /* INCIDENT */
  getIncidents: () => apiGet("/incidents"),

  /* ALERT */
  getMaintenanceAlerts: () => apiGet("/alerts/maintenance"),
  getRepeatedIncidentAlerts: () => apiGet("/alerts/incidents/repeat"),
};
