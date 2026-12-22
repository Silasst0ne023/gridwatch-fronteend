/* GRIDWATCH GH - frontend client for the Node.js/PostgreSQL API. */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const TOKEN_KEY = "gridwatch_token";
let user = null;
let reportCache = [];
let tipCache = [];
let authMode = "login";
let editingTipId = null;
const API = (window.GRIDWATCH_CONFIG?.API_BASE_URL || "http://localhost:5000/api").replace(/\/$/, "");

function escapeHTML(value = "") { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function token() { return localStorage.getItem(TOKEN_KEY); }
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token()) headers.Authorization = `Bearer ${token()}`;
  let response;
  try { response = await fetch(`${API}${path}`, { ...options, headers }); }
  catch { throw new Error("Cannot reach the GRIDWATCH API. Check that the backend is running and the API URL is correct."); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token()) { localStorage.removeItem(TOKEN_KEY); user = null; renderUser(); }
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}
function toast(message) { const el = $("#toast"); el.textContent = message; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 3000); }
function timeAgo(value) { const mins = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000)); if (mins < 1) return "Just now"; if (mins < 60) return `${mins} min ago`; const hours = Math.floor(mins / 60); if (hours < 24) return `${hours} hr${hours > 1 ? "s" : ""} ago`; return `${Math.floor(hours / 24)} day(s) ago`; }
function statusClass(status) { return status === "Outage" ? "outage" : status === "Power On" ? "on" : "low"; }
function currentUser() { return user; }
function setAuthMode(mode) { authMode = mode; $("#auth-title").textContent = mode === "login" ? "Sign in" : "Create your account"; $("#auth-submit").textContent = mode === "login" ? "Sign in" : "Create account"; $$(".auth-tab").forEach(b => b.classList.toggle("active", b.dataset.authMode === mode)); $$(".register-only").forEach(el => el.classList.toggle("hidden", mode !== "register")); $("#auth-message").textContent = ""; }
function showView(name) { if (name === "admin" && user?.role !== "admin") { toast("Admin access is required."); return; } $$(".view").forEach(v => v.classList.toggle("active", v.id === `view-${name}`)); $$(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === name)); $("#page-name").textContent = ({overview:"Overview",admin:"Admin panel",tips:"Safety & energy tips",profile:"My profile",reports:"Power reports"})[name]; $("#sidebar").classList.remove("open"); if (name === "admin") refreshAdmin(); if (name === "tips") refreshTips(); }
function renderUser() { const name = user?.name || "Guest user"; $("#side-name").textContent = name; $("#side-role").textContent = user ? (user.role === "admin" ? "Administrator" : "Community member") : "Not signed in"; $("#side-avatar").textContent = name[0].toUpperCase(); $("#profile-avatar").textContent = name[0].toUpperCase(); $("#profile-display-name").textContent = name; $("#profile-email").textContent = user?.email || "Sign in to manage your profile"; $("#profile-name").value = user?.name || ""; $("#profile-email-input").value = user?.email || ""; $("#profile-area").value = user?.area || ""; $("#profile-backup").value = user?.backup_setup || "None"; $("#current-area").textContent = user?.area || "Choose an area in your profile"; $("#greeting-name").textContent = user ? `, ${name.split(" ")[0]}` : ""; $("#auth-button").textContent = user ? "↪" : "↗"; $("#auth-button").title = user ? "Sign out" : "Sign in"; $$(".admin-only").forEach(x => x.classList.toggle("hidden", user?.role !== "admin")); if (user?.role !== "admin" && $("#view-admin").classList.contains("active")) showView("overview"); }
function reportCard(r, admin = false) { const cls = statusClass(r.status); return `<article class="report-card"><div class="status-mark ${cls}">${r.status === "Outage" ? "⚡" : r.status === "Power On" ? "✓" : "!"}</div><div class="report-main"><div class="report-title">${escapeHTML(r.area)} <span class="status-pill ${cls}">${escapeHTML(r.status)}</span></div><div class="report-sub">${escapeHTML(r.notes || "No additional details provided.")}</div></div><div class="report-meta"><span>${escapeHTML(r.author || "Community member")}</span><span>${timeAgo(r.created_at)}</span><button class="confirm-button ${r.confirmed_by_me ? "confirmed" : ""}" data-confirm="${r.id}" ${!user || r.confirmed_by_me ? "disabled" : ""}>✓ ${r.confirmations || 0} confirm</button>${admin ? `<button class="moderate-button" data-verify="${r.id}" ${r.verified ? "disabled" : ""}>${r.verified ? "Verified" : "Verify"}</button><button class="moderate-button" data-delete="${r.id}">Remove</button>` : ""}</div></article>`; }
function renderReports() { const all = reportCache; const overviewQ = $("#overview-search").value.toLowerCase(); const overviewS = $("#overview-status").value; const overview = all.filter(r => r.area.toLowerCase().includes(overviewQ) && (!overviewS || r.status === overviewS)).slice(0, 4); $("#overview-report-list").innerHTML = overview.length ? overview.map(r => reportCard(r)).join("") : '<div class="empty-state">No reports match your search.</div>'; const q = $("#report-search").value.toLowerCase(); const s = $("#report-filter-status").value; const recency = $("#report-sort").value; const filtered = all.filter(r => r.area.toLowerCase().includes(q) && (!s || r.status === s)); const now = Date.now(); const maxAge = {"24h":86400000,"7d":604800000,"30d":2592000000}[recency]; const finalList = filtered.filter(r => !maxAge || now - new Date(r.created_at).getTime() <= maxAge); $("#all-report-list").innerHTML = finalList.length ? finalList.map(r => reportCard(r)).join("") : '<div class="empty-state">No reports found. Be the first to share an update.</div>'; const today = all.filter(r => now - new Date(r.created_at).getTime() < 86400000); $("#stat-reports").textContent = today.length; $("#stat-outages").textContent = new Set(today.filter(r => r.status === "Outage").map(r => r.area.toLowerCase())).size; $("#stat-on").textContent = today.filter(r => r.status === "Power On").length; }
async function refreshReports() { const data = await api("/reports?limit=200"); reportCache = data.reports || []; renderReports(); await refreshAreaSummary(); }
async function refreshAreaSummary() {
  const area = user?.area?.trim();
  if (!area) { $("#area-summary").textContent = "Sign in and set your neighbourhood in My profile to see a seven-day summary."; return; }
  try {
    const result = await api(`/reports/area-summary?area=${encodeURIComponent(area)}`);
    const total = result.summary.reduce((n, row) => n + row.reports, 0);
    const details = result.summary.map(row => `${row.status}: ${row.reports}`).join(" · ");
    $("#area-summary").textContent = total ? `${total} report(s) in ${area} over the last 7 days. ${details}.` : `No reports have been submitted for ${area} in the last 7 days.`;
  } catch (e) { $("#area-summary").textContent = e.message; }
}
function renderTips() { const q = $("#tip-search").value.toLowerCase(); const topic = $("#tip-filter").value; const list = tipCache.filter(t => (`${t.title} ${t.body} ${t.topic}`).toLowerCase().includes(q) && (!topic || t.topic === topic)); $("#tips-grid").innerHTML = list.length ? list.map(t => `<article class="tip-card"><div class="tip-card-icon">✳</div><h3>${escapeHTML(t.title)}</h3><p>${escapeHTML(t.body)}</p><div class="tip-card-foot"><span class="topic-tag">${escapeHTML(t.topic)}</span><button class="bookmark ${t.bookmarked ? "saved" : ""}" data-bookmark="${t.id}" aria-label="Bookmark tip">${t.bookmarked ? "★" : "☆"}</button>${user?.role === "admin" ? `<button class="moderate-button" data-edit-tip="${t.id}">Edit</button>` : ""}</div></article>`).join("") : '<div class="empty-state">No tips match your search.</div>'; }
async function refreshTips() { const params = new URLSearchParams({ search: $("#tip-search").value, topic: $("#tip-filter").value }); const data = await api(`/tips?${params}`); tipCache = data.tips || []; renderTips(); }
async function refreshAdmin() { if (user?.role !== "admin") return; try { const [summary, reports] = await Promise.all([api("/admin/summary"), api("/reports?limit=200")]); const s = summary.summary; $("#admin-total").textContent = s.total_reports; $("#admin-users").textContent = s.registered_users; $("#admin-outage-areas").textContent = s.active_outage_areas; reportCache = reports.reports || []; $("#admin-report-list").innerHTML = reportCache.length ? reportCache.map(r => reportCard(r, true)).join("") : '<div class="empty-state">There are no reports to review.</div>'; await refreshTips(); } catch (e) { toast(e.message); } }
function openDialog(id) { $("#" + id).showModal(); }
function closeDialog(id) { $("#" + id).close(); }
async function start() {
  try { const health = await api("/health"); if (health.status !== "ok") throw new Error("API health check failed."); }
  catch (e) { toast(e.message); }
  if (token()) { try { const data = await api("/auth/me"); user = data.user; } catch { localStorage.removeItem(TOKEN_KEY); user = null; } }
  renderUser();
  try { await Promise.all([refreshReports(), refreshTips()]); } catch (e) { toast(e.message); }
  $$(".nav-link").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
  $$('[data-goto]').forEach(b => b.addEventListener("click", () => showView(b.dataset.goto)));
  $("#mobile-menu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#auth-button").addEventListener("click", async () => { if (user) { localStorage.removeItem(TOKEN_KEY); user = null; renderUser(); await refreshReports(); toast("You have signed out."); showView("overview"); } else { setAuthMode("login"); openDialog("auth-dialog"); } });
  ["#top-report", "#new-report"].forEach(sel => $(sel).addEventListener("click", () => { if (!user) { toast("Please sign in before posting a report."); openDialog("auth-dialog"); } else openDialog("report-dialog"); }));
  $$('[data-close]').forEach(b => b.addEventListener("click", () => closeDialog(b.dataset.close)));
  ["#overview-search", "#overview-status", "#report-search", "#report-filter-status", "#report-sort"].forEach(sel => $(sel).addEventListener("input", renderReports));
  ["#tip-search", "#tip-filter"].forEach(sel => $(sel).addEventListener("input", () => refreshTips().catch(e => toast(e.message))));
  $("#report-form").addEventListener("submit", async e => { e.preventDefault(); try { const d = Object.fromEntries(new FormData(e.currentTarget)); await api("/reports", { method:"POST", body:JSON.stringify(d) }); e.currentTarget.reset(); closeDialog("report-dialog"); await refreshReports(); toast("Your report has been submitted."); showView("reports"); } catch (err) { toast(err.message); } });
  $("#profile-form").addEventListener("submit", async e => { e.preventDefault(); if (!user) { openDialog("auth-dialog"); return; } const d = Object.fromEntries(new FormData(e.currentTarget)); try { const result = await api("/profile", { method:"PATCH", body:JSON.stringify({ name:d.name, area:d.area, backup_setup:d.backup }) }); user = result.user; renderUser(); await refreshAreaSummary(); $("#profile-message").textContent = "Profile saved."; toast("Profile updated."); } catch (err) { toast(err.message); } });
  $("#auth-form").addEventListener("submit", async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.currentTarget)); const body = authMode === "register" ? { name:d.name, email:d.email, password:d.password, area:d.area, backup_setup:d.backup } : { email:d.email, password:d.password }; try { const result = await api(`/auth/${authMode === "register" ? "register" : "login"}`, { method:"POST", body:JSON.stringify(body) }); localStorage.setItem(TOKEN_KEY, result.token); user = result.user; renderUser(); closeDialog("auth-dialog"); e.currentTarget.reset(); await Promise.all([refreshReports(), refreshTips()]); toast(authMode === "register" ? "Account created." : "You are signed in."); showView("overview"); } catch (err) { $("#auth-message").textContent = err.message; } });
  $$(".auth-tab").forEach(b => b.addEventListener("click", () => setAuthMode(b.dataset.authMode)));
  $("#admin-tip-form").addEventListener("submit", async e => { e.preventDefault(); if (user?.role !== "admin") return; const d = Object.fromEntries(new FormData(e.currentTarget)); try { await api(editingTipId ? `/tips/${editingTipId}` : "/tips", { method:editingTipId ? "PATCH" : "POST", body:JSON.stringify(d) }); editingTipId = null; e.currentTarget.reset(); $("#admin-tip-message").textContent = "Advisory saved."; await refreshTips(); toast("Safety advisory saved."); } catch (err) { toast(err.message); } });
  document.addEventListener("click", async e => {
    const confirmBtn = e.target.closest("[data-confirm]"); if (confirmBtn) { if (!user) { openDialog("auth-dialog"); return; } try { await api(`/reports/${confirmBtn.dataset.confirm}/confirm`, { method:"POST", body:"{}" }); await refreshReports(); toast("Thanks for confirming this report."); } catch (err) { toast(err.message); } }
    const bookmark = e.target.closest("[data-bookmark]"); if (bookmark) { if (!user) { toast("Sign in to bookmark tips."); openDialog("auth-dialog"); return; } try { await api(`/tips/${bookmark.dataset.bookmark}/bookmark`, { method:"POST", body:"{}" }); await refreshTips(); } catch (err) { toast(err.message); } }
    const verify = e.target.closest("[data-verify]"); if (verify && user?.role === "admin") { try { await api(`/admin/reports/${verify.dataset.verify}/verify`, { method:"PATCH", body:"{}" }); await refreshAdmin(); toast("Report verified."); } catch (err) { toast(err.message); } }
    const del = e.target.closest("[data-delete]"); if (del && user?.role === "admin" && confirm("Remove this report from the feed?")) { try { await api(`/admin/reports/${del.dataset.delete}`, { method:"DELETE" }); await refreshAdmin(); toast("Report removed."); } catch (err) { toast(err.message); } }
    const edit = e.target.closest("[data-edit-tip]"); if (edit && user?.role === "admin") { const tip = tipCache.find(t => String(t.id) === edit.dataset.editTip); if (tip) { editingTipId = tip.id; const form = $("#admin-tip-form"); form.elements.title.value = tip.title; form.elements.topic.value = tip.topic; form.elements.body.value = tip.body; $("#admin-tip-message").textContent = "Editing existing advisory. Submit to save changes."; showView("admin"); } }
  });
}
document.addEventListener("DOMContentLoaded", start);
