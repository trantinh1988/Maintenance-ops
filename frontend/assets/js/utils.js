/* ================= DATE ================= */
function formatDate(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString("vi-VN");
}

/* ================= BADGE ================= */
function statusBadge(status) {
  if (status === "open") {
    return `<span class="badge danger">OPEN</span>`;
  }
  if (status === "closed") {
    return `<span class="badge success">CLOSED</span>`;
  }
  return `<span class="badge info">${status}</span>`;
}

/* ================= TEXT ================= */
function safeText(val) {
  return val === null || val === undefined ? "" : val;
}
