const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const safeImage = (url) => /^https?:\/\//i.test(url || "") || (url || "").startsWith("/") && !(url || "").startsWith("//") ? url : "";
const siteData = { videos: [], events: [], tournaments: [], team: [], announcements: [] };
let selectedCategory = "All";

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
  });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

function dateLabel(value) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric"
  }).format(date).toUpperCase();
}

function renderVideos() {
  const query = ($("#video-search")?.value || "").trim().toLowerCase();
  const videos = siteData.videos.filter(video =>
    (selectedCategory === "All" || video.category === selectedCategory) &&
    `${video.title} ${video.category} ${video.platform}`.toLowerCase().includes(query)
  );
  const grid = $("#video-grid");
  if (!grid) return;
  grid.innerHTML = videos.length ? videos.map(video => `
    <article class="video-card" role="button" tabindex="0" data-video-id="${video.id}" aria-label="Play ${escapeHtml(video.title)}">
      <div class="video-thumb">${video.thumbnail ? `<img src="${escapeHtml(safeImage(video.thumbnail))}" alt="" loading="lazy">` : ""}
        <span class="video-platform">${escapeHtml(video.platform)}</span><span class="play-button">▶</span><span class="video-duration">WATCH ↗</span>
      </div><div class="video-meta"><small>${escapeHtml(video.category).toUpperCase()}</small><h3>${escapeHtml(video.title)}</h3></div>
    </article>`).join("") : `<div class="empty-state">No videos in this collection yet. Try another filter.</div>`;
}

function renderEvents() {
  const upcoming = siteData.events.filter(event => event.status !== "archived");
  $("#event-grid").innerHTML = upcoming.length ? upcoming.map(event => `
    <article class="event-card">
      <div class="event-image" style="background-image:url('${escapeHtml(safeImage(event.banner))}')"></div>
      <div class="event-content"><span class="event-date">${escapeHtml(dateLabel(event.date))}</span>
        <h3>${escapeHtml(event.title)}</h3><p>${escapeHtml(event.description)}</p>
        <div class="event-bottom"><span class="event-location">${escapeHtml(event.location)}</span>
          <button class="event-join" data-register-kind="event" data-selection="${event.id}">APPLY NOW <b>↗</b></button></div>
      </div></article>`).join("") : `<div class="empty-state">New dates are on the way. Stay close.</div>`;
}

function renderTournament() {
  const tournament = siteData.tournaments.find(item => item.status !== "archived");
  const target = $("#tournament-feature");
  if (!tournament) {
    target.innerHTML = `<div class="tournament-top">NEXT COMMUNITY MATCH <b>STAY TUNED</b></div><h3>New tournament soon.</h3><p>Follow the crew for the next drop.</p>`;
    return;
  }
  target.innerHTML = `<div class="tournament-top"><span>${escapeHtml(tournament.game.toUpperCase())} / COMMUNITY CUP</span><b>${escapeHtml(tournament.status.toUpperCase())}</b></div>
    <h3>${escapeHtml(tournament.title)}</h3><p>${escapeHtml(tournament.description)}</p>
    <div class="tournament-details"><span>${escapeHtml(dateLabel(tournament.date))}</span><span>${escapeHtml(tournament.prize)}</span></div>
    <button class="button button-red tournament-join" data-register-kind="tournament" data-selection="${tournament.id}">JOIN TOURNAMENT <span>↗</span></button>`;
}

function renderTeam() {
  const cards = siteData.team.slice().sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  $("#team-grid").innerHTML = cards.length ? cards.map(member => `
    <article class="team-card">${member.photo ? `<img src="${escapeHtml(safeImage(member.photo))}" alt="${escapeHtml(member.name)}" loading="lazy">` : ""}
      <div class="team-info"><small>${escapeHtml(member.role.toUpperCase())}</small><h3>${escapeHtml(member.name)}</h3><p>${escapeHtml(member.bio)}</p></div></article>`).join("") : `<div class="empty-state">Meet the crew soon.</div>`;
}

async function loadSite() {
  try {
    const data = await api("/api/site");
    Object.assign(siteData, data);
    renderVideos(); renderEvents(); renderTournament(); renderTeam();
    const active = siteData.announcements.find(item => Number(item.active) === 1);
    if (active && !sessionStorage.getItem("tbg-announcement-dismissed")) {
      $("#announcement-copy").textContent = `${active.title} — ${active.body}`;
      $("#announcement-bar").hidden = false;
    }
  } catch (error) {
    console.error(error);
  }
}

function videoEmbed(url, platform) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith("youtube.com") || parsed.hostname === "youtu.be") {
      const id = parsed.hostname === "youtu.be" ? parsed.pathname.slice(1) : parsed.searchParams.get("v") || parsed.pathname.split("/").filter(Boolean).pop();
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0` : url;
    }
    if (parsed.hostname.includes("facebook.com")) {
      return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=true`;
    }
    if (parsed.hostname.includes("instagram.com")) {
      return `${parsed.origin}${parsed.pathname.replace(/\/?$/, "/")}embed`;
    }
  } catch { /* Invalid or relative links open in the player as provided. */ }
  return url;
}

function openRegistration(kind, selection) {
  const form = $("#registration-form");
  const select = $('select[name="selection_select"]', form);
  const records = kind === "event" ? siteData.events : siteData.tournaments;
  const available = records.filter(record => record.status !== "archived");
  form.elements.kind.value = kind;
  form.elements.selection.value = selection;
  select.innerHTML = available.map(record => `<option value="${record.id}">${escapeHtml(record.title)}</option>`).join("");
  select.value = String(selection);
  $("#selection-label").firstChild.textContent = kind === "event" ? "Choose your event" : "Choose your tournament";
  $("#register-heading").innerHTML = kind === "event" ? "SAVE YOUR SPOT<span class=\"red\">.</span>" : "JOIN THE MATCH<span class=\"red\">.</span>";
  $("#status-form").hidden = true;
  $("#register-dialog").showModal();
  document.body.classList.add("dialog-open");
}

function closeDialog(dialog) {
  dialog.close();
  document.body.classList.remove("dialog-open");
}

function setFeedback(target, message, success = false) {
  target.textContent = message;
  target.classList.toggle("success", success);
}

function initPublic() {
  $("#year").textContent = new Date().getFullYear();
  loadSite();
  $("#category-filters").addEventListener("click", event => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    selectedCategory = button.dataset.category;
    $$(".filter-chip").forEach(chip => chip.classList.toggle("active", chip === button));
    renderVideos();
  });
  $("#video-search").addEventListener("input", renderVideos);
  $("#video-grid").addEventListener("click", event => {
    const card = event.target.closest("[data-video-id]");
    if (!card) return;
    const video = siteData.videos.find(item => String(item.id) === card.dataset.videoId);
    if (!video) return;
    $("#player-title").textContent = video.title;
    const frame = $("#player-frame");
    frame.innerHTML = "";
    const iframe = document.createElement("iframe");
    iframe.src = videoEmbed(video.url, video.platform);
    iframe.title = video.title;
    iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    iframe.allowFullscreen = true;
    frame.append(iframe);
    $("#player-dialog").showModal();
    document.body.classList.add("dialog-open");
  });
  $("#video-grid").addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      const card = event.target.closest("[data-video-id]");
      if (card) { event.preventDefault(); card.click(); }
    }
  });
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-register-kind]");
    if (button) openRegistration(button.dataset.registerKind, button.dataset.selection);
  });
  $("#registration-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    form.elements.selection.value = form.elements.selection_select.value;
    const kind = form.elements.kind.value;
    const feedback = $(".form-feedback", form);
    setFeedback(feedback, "Sending your application…");
    try {
      const payload = Object.fromEntries(new FormData(form));
      delete payload.kind; delete payload.selection_select;
      payload[kind === "event" ? "event_id" : "tournament_id"] = payload.selection;
      delete payload.selection;
      const result = await api(`/api/${kind === "event" ? "applications" : "registrations"}`, { method: "POST", body: JSON.stringify(payload) });
      setFeedback(feedback, result.message, true);
      form.reset();
    } catch (error) { setFeedback(feedback, error.message); }
  });
  $("#status-lookup").addEventListener("click", () => { $("#status-form").hidden = false; });
  $("#status-form").addEventListener("submit", async event => {
    event.preventDefault();
    const phone = new FormData(event.currentTarget).get("phone");
    const feedback = $(".form-feedback", event.currentTarget);
    feedback.replaceChildren();
    try {
      const result = await api(`/api/status?phone=${encodeURIComponent(phone)}`);
      const records = [...result.applications, ...result.registrations];
      if (!records.length) { setFeedback(feedback, "No applications found for that number."); return; }
      records.forEach(item => {
        const row = document.createElement("p");
        row.className = "status-result";
        row.textContent = `${item.selection} — ${item.status}`;
        feedback.append(row);
      });
    } catch (error) { setFeedback(feedback, error.message); }
  });
  $("#contact-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const feedback = $(".form-feedback", form);
    setFeedback(feedback, "Sending…");
    try {
      await api("/api/contact", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      setFeedback(feedback, "Thanks for reaching out. Your message is with the crew.", true);
      form.reset();
    } catch (error) { setFeedback(feedback, error.message); }
  });
  $$(".dialog-close").forEach(button => button.addEventListener("click", () => closeDialog(button.closest("dialog"))));
  $$(".player-dialog,.image-dialog,.register-dialog").forEach(dialog => {
    dialog.addEventListener("click", event => {
      if (event.target === dialog) closeDialog(dialog);
      if (event.target === dialog && dialog.id === "player-dialog") $("#player-frame").replaceChildren();
    });
    dialog.addEventListener("close", () => {
      document.body.classList.remove("dialog-open");
      if (dialog.id === "player-dialog") $("#player-frame").replaceChildren();
    });
  });
  $$(".gallery-tile").forEach(tile => tile.addEventListener("click", () => {
    $("#gallery-image").src = tile.dataset.image;
    $("#image-dialog").showModal();
    document.body.classList.add("dialog-open");
  }));
  $(".announcement-close").addEventListener("click", () => {
    $("#announcement-bar").hidden = true;
    sessionStorage.setItem("tbg-announcement-dismissed", "1");
  });
  const menuButton = $(".menu-toggle");
  menuButton.addEventListener("click", () => {
    const open = $(".main-nav").classList.toggle("open");
    menuButton.setAttribute("aria-expanded", String(open));
  });
  $$(".main-nav a").forEach(link => link.addEventListener("click", () => {
    $(".main-nav").classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
  }));
}

const adminFields = {
  videos: [["title","Title","text",1],["category","Category","text",1],["platform","Platform","select",1,["YouTube","Facebook","Instagram","Other"]],["url","Video URL","url",1],["thumbnail","Thumbnail URL","text"],["featured","Featured","checkbox"]],
  events: [["title","Title","text",1],["date","Date","date",1],["location","Location","text",1],["description","Details","textarea",1],["banner","Banner image URL","text"],["status","Status","select",0,["upcoming","archived"]]],
  tournaments: [["title","Tournament title","text",1],["game","Game","text",1],["date","Date","date",1],["location","Location","text",1],["description","Details","textarea",1],["rules","Rules","textarea"],["prize","Prize","text"],["status","Status","select",0,["upcoming","archived"]]],
  team: [["name","Name","text",1],["role","Role","text",1],["photo","Photo URL","text"],["bio","Short bio","textarea"],["sort_order","Sort order","number"]],
  announcements: [["title","Announcement","text",1],["body","Message","textarea",1],["active","Active","checkbox"]]
};
let adminData = {};
let activeAdminTab = "overview";

function adminForm(collection, record = {}) {
  const fields = adminFields[collection];
  const inputs = fields.map(([name, title, type, required = 0, options = []]) => {
    const value = record[name] ?? (type === "checkbox" ? 0 : "");
    if (type === "checkbox") return `<label><input name="${name}" type="checkbox" ${Number(value) ? "checked" : ""}> ${title}</label>`;
    if (type === "select") return `<label>${title}<select name="${name}" ${required ? "required" : ""}>${options.map(option => `<option ${value === option ? "selected" : ""}>${option}</option>`).join("")}</select></label>`;
    if (type === "textarea") return `<label class="wide">${title}<textarea name="${name}" ${required ? "required" : ""}>${escapeHtml(value)}</textarea></label>`;
    return `<label>${title}<input name="${name}" type="${type}" value="${escapeHtml(value)}" ${required ? "required" : ""}></label>`;
  }).join("");
  return `<form class="admin-form" data-collection="${collection}" data-id="${record.id || ""}">${inputs}<button class="button button-red" type="submit">${record.id ? "SAVE CHANGES" : "ADD TO SITE"} <span>↗</span></button><p class="form-feedback wide" aria-live="polite"></p></form>`;
}

function rowFor(collection, record) {
  const title = record.title || record.name || record.email || `#${record.id}`;
  const detail = collection === "applications" ? `Event #${record.event_id} · ${record.phone} · age ${record.age}` :
    collection === "registrations" ? `Tournament #${record.tournament_id} · ${record.phone} · age ${record.age}` :
    collection === "contacts" ? `${record.email} · ${record.created_at}` :
    [record.category || record.role || record.game || record.location || "", record.date || "", record.status || ""].filter(Boolean).join(" · ");
  const review = ["applications", "registrations"].includes(collection);
  const contentDelete = Object.hasOwn(adminFields, collection);
  return `<div class="admin-row"><div class="admin-row-main"><b>${escapeHtml(title)}</b><small>${escapeHtml(detail)}${review ? ` · <strong>${escapeHtml(record.status)}</strong>` : ""}</small></div><div class="admin-actions">
    ${review ? `<button class="approve" data-review="${collection}" data-id="${record.id}" data-status="approved">APPROVE</button><button class="reject" data-review="${collection}" data-id="${record.id}" data-status="rejected">REJECT</button>` : ""}
    ${contentDelete ? `<button data-edit="${collection}" data-id="${record.id}">EDIT</button><button class="delete" data-delete="${collection}" data-id="${record.id}">DELETE</button>` : ""}</div></div>`;
}

function renderAdmin() {
  const panel = $("#admin-panel");
  if (activeAdminTab === "overview") {
    const pending = [...(adminData.applications || []), ...(adminData.registrations || [])].filter(item => item.status === "pending");
    panel.innerHTML = `<div class="admin-stats">${[
      ["VIDEOS", "videos"], ["UPCOMING EVENTS", "events"], ["PENDING REVIEWS", "pending"], ["PLAYER SIGN-UPS", "registrations"]
    ].map(([label, key]) => `<div class="admin-stat"><span>${label}</span><b>${key === "pending" ? pending.length : (adminData[key] || []).length}</b></div>`).join("")}</div>
      <div class="admin-list-heading"><h3>NEEDS YOUR EYES</h3><button class="admin-add-button" data-goto-tab="applications">VIEW APPLICATIONS ↗</button></div>
      <div class="admin-list">${pending.slice(0, 5).map(item => rowFor("applications", item)).join("") || `<div class="admin-empty">Nothing waiting for approval. Nice work.</div>`}</div>`;
    return;
  }
  if (activeAdminTab === "applications" || activeAdminTab === "registrations" || activeAdminTab === "contacts") {
    const list = adminData[activeAdminTab] || [];
    const heading = { applications: "EVENT APPLICATIONS", registrations: "TOURNAMENT PLAYERS", contacts: "INBOX" }[activeAdminTab];
    panel.innerHTML = `<div class="admin-list-heading"><h2>${heading}</h2><span class="section-note">${list.length} TOTAL</span></div>
      <div class="admin-list">${list.map(item => rowFor(activeAdminTab, item)).join("") || `<div class="admin-empty">Nothing here yet.</div>`}</div>`;
    return;
  }
  const collection = activeAdminTab;
  panel.innerHTML = `<div class="admin-list-heading"><h2>${collection.toUpperCase()}</h2><button class="admin-add-button" id="toggle-add">+ ADD ${collection.slice(0, -1).toUpperCase()}</button></div>
    ${adminForm(collection)}<div class="admin-list" id="managed-list">${(adminData[collection] || []).map(record => rowFor(collection, record)).join("") || `<div class="admin-empty">Nothing published yet.</div>`}</div>`;
  $(".admin-form", panel).hidden = true;
}

async function reloadAdmin() {
  adminData = await api("/api/admin/data");
  renderAdmin();
}

function showAdmin() {
  const adminPage = $("#admin-page");
  if (!adminPage) return;
  document.querySelector("header.site-header").hidden = true;
  document.querySelector("main:not(#admin-page)").hidden = true;
  $$(".site-footer, .announcement, dialog").forEach(element => element.hidden = true);
  adminPage.hidden = false;
  api("/api/admin/session").then(async result => {
    $("#admin-login").hidden = result.authenticated;
    $("#dashboard").hidden = !result.authenticated;
    if (result.authenticated) await reloadAdmin();
  }).catch(error => {
    $("#admin-login").hidden = false;
    setFeedback($(".form-feedback", $("#login-form")), error.message);
  });
}

function initAdmin() {
  showAdmin();
  $("#login-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const feedback = $(".form-feedback", form);
    setFeedback(feedback, "Signing in…");
    try {
      await api("/api/admin/login", { method: "POST", body: JSON.stringify({ password: form.elements.password.value }) });
      $("#admin-login").hidden = true; $("#dashboard").hidden = false; form.reset();
      await reloadAdmin();
    } catch (error) { setFeedback(feedback, error.message); }
  });
  $("#logout-button").addEventListener("click", async () => {
    try { await api("/api/admin/logout", { method: "POST", body: "{}" }); window.location.assign("/"); }
    catch (error) { window.alert(error.message); }
  });
  $("#admin-tabs").addEventListener("click", event => {
    const tab = event.target.closest("[data-tab]");
    if (!tab) return;
    activeAdminTab = tab.dataset.tab;
    $$("#admin-tabs button").forEach(button => button.classList.toggle("active", button === tab));
    renderAdmin();
  });
  $("#admin-panel").addEventListener("click", async event => {
    const toggle = event.target.closest("#toggle-add");
    if (toggle) { $(".admin-form", $("#admin-panel")).hidden = false; $(".admin-form input", $("#admin-panel"))?.focus(); return; }
    const jump = event.target.closest("[data-goto-tab]");
    if (jump) { $(`[data-tab="${jump.dataset.gotoTab}"]`, $("#admin-tabs")).click(); return; }
    const edit = event.target.closest("[data-edit]");
    if (edit) {
      const record = adminData[edit.dataset.edit].find(item => String(item.id) === edit.dataset.id);
      const form = adminForm(edit.dataset.edit, record);
      $("#admin-panel").insertAdjacentHTML("afterbegin", form);
      $(".admin-form", $("#admin-panel")).hidden = false;
      $(".admin-form input", $("#admin-panel"))?.focus();
      return;
    }
    const remove = event.target.closest("[data-delete]");
    if (remove && window.confirm("Remove this item from the website?")) {
      try { await api(`/api/admin/${remove.dataset.delete}/${remove.dataset.id}`, { method: "DELETE" }); await reloadAdmin(); }
      catch (error) { window.alert(error.message); }
      return;
    }
    const review = event.target.closest("[data-review]");
    if (review) {
      try {
        await api(`/api/admin/${review.dataset.review}/${review.dataset.id}`, {
          method: "PATCH", body: JSON.stringify({ status: review.dataset.status })
        });
        await reloadAdmin();
      } catch (error) { window.alert(error.message); }
    }
  });
  $("#admin-panel").addEventListener("submit", async event => {
    const form = event.target.closest(".admin-form");
    if (!form) return;
    event.preventDefault();
    const payload = {};
    new FormData(form).forEach((value, key) => { payload[key] = value; });
    $$('input[type="checkbox"]', form).forEach(input => { payload[input.name] = input.checked ? 1 : 0; });
    const collection = form.dataset.collection;
    const endpoint = `/api/admin/${collection}${form.dataset.id ? `/${form.dataset.id}` : ""}`;
    const feedback = $(".form-feedback", form);
    setFeedback(feedback, "Saving…");
    try {
      await api(endpoint, { method: form.dataset.id ? "PATCH" : "POST", body: JSON.stringify(payload) });
      await reloadAdmin();
    } catch (error) { setFeedback(feedback, error.message); }
  });
}

if (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/")) initAdmin();
else initPublic();
