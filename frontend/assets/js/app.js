/* ================= NAVIGATION ================= */
function showView(viewId, el) {
  document.querySelectorAll(".view").forEach(v => v.classList.add("hidden"));
  document.getElementById(viewId).classList.remove("hidden");

  document.querySelectorAll(".sidebar a").forEach(a => a.classList.remove("active"));
  el.classList.add("active");

  if (viewId === "stores") loadStores();
  if (viewId === "maintenance") loadMaintenance();
  if (viewId === "incidents") loadIncidents();
  if (viewId === "alerts") loadAlerts();
}

/* ================= STORES ================= */
async function loadStores() {
  const tbody = document.getElementById("storeTable");
  tbody.innerHTML = "<tr><td colspan='4'>Loading...</td></tr>";

  try {
    const data = await APIService.getStores();
    tbody.innerHTML = "";

    data.forEach(s => {
      tbody.innerHTML += `
        <tr>
          <td>${s.id}</td>
          <td>${s.name}</td>
          <td>${safeText(s.region)}</td>
          <td class="status-active">${s.status}</td>
        </tr>
      `;
    });
  } catch (e) {
    tbody.innerHTML = "<tr><td colspan='4'>Error loading data</td></tr>";
  }
}

/* ================= MAINTENANCE ================= */
async function loadMaintenance() {
  const tbody = document.getElementById("maintenanceTable");
  tbody.innerHTML = "<tr><td colspan='4'>Loading...</td></tr>";

  try {
    const data = await APIService.getMaintenancePlans();
    tbody.innerHTML = "";

    data.forEach(m => {
      tbody.innerHTML += `
        <tr>
          <td>${m.store_id}</td>
          <td>${m.system_type_id}</td>
          <td>${formatDate(m.next_date)}</td>
          <td>${m.status}</td>
        </tr>
      `;
    });
  } catch (e) {
    tbody.innerHTML = "<tr><td colspan='4'>Error loading data</td></tr>";
  }
}

/* ================= INCIDENTS ================= */
async function loadIncidents() {
  const tbody = document.getElementById("incidentTable");
  tbody.innerHTML = "<tr><td colspan='4'>Loading...</td></tr>";

  try {
    const data = await APIService.getIncidents();
    tbody.innerHTML = "";

    data.forEach(i => {
      tbody.innerHTML += `
        <tr>
          <td>${i.id}</td>
          <td>${i.store_id}</td>
          <td>${i.system_type_id}</td>
          <td>${statusBadge(i.status)}</td>
        </tr>
      `;
    });
  } catch (e) {
    tbody.innerHTML = "<tr><td colspan='4'>Error loading data</td></tr>";
  }
}

/* ================= ALERTS ================= */
async function loadAlerts() {
  const maintList = document.getElementById("maintenanceAlerts");
  const incList = document.getElementById("incidentAlerts");

  maintList.innerHTML = "<li>Loading...</li>";
  incList.innerHTML = "<li>Loading...</li>";

  try {
    const maint = await APIService.getMaintenanceAlerts();
    const inc = await APIService.getRepeatedIncidentAlerts();

    maintList.innerHTML = "";
    incList.innerHTML = "";

    maint.forEach(a => {
      maintList.innerHTML += `
        <li class="${a.level === "overdue" ? "danger" : ""}">
          Store ${a.store_id} – System ${a.system_type_id}
          <span class="badge ${a.level === "overdue" ? "danger" : "warning"}">
            ${a.level.toUpperCase()}
          </span>
          (${a.days_left} ngày)
        </li>
      `;
    });

    inc.forEach(a => {
      incList.innerHTML += `
        <li class="danger">
          Store ${a.store_id} – System ${a.system_type_id}
          <span class="badge danger">
            ${a.count} lần / ${a.period_days} ngày
          </span>
        </li>
      `;
    });

  } catch (e) {
    maintList.innerHTML = "<li>Error loading alerts</li>";
    incList.innerHTML = "<li>Error loading alerts</li>";
  }
}
