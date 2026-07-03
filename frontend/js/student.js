// ── Session state ─────────────────────────────────────────────────────────────

const session = {
  studentId: null,
  animalName: null,
  personalCode: null,
  classroomId: null,
  classroomName: null,
};

function _storeSession(data) {
  session.studentId = data.student_id;
  session.animalName = data.animal_name;
  session.personalCode = data.personal_code;
  session.classroomId = data.classroom_id;
  session.classroomName = data.classroom_name;
}

// ── Animal emoji map ───────────────────────────────────────────────────────────

const ANIMAL_EMOJI = {
  Albatross:  "🐦",
  Axolotl:    "🦎",
  Badger:     "🦡",
  Barracuda:  "🐟",
  Bison:      "🦬",
  Blobfish:   "🐡",
  Capybara:   "🐭",
  Chameleon:  "🦎",
  Cheetah:    "🐆",
  Chinchilla: "🐭",
  Chipmunk:   "🐿️",
  Condor:     "🦅",
  Coyote:     "🐺",
  Dingo:      "🐕",
  Dolphin:    "🐬",
  Echidna:    "🦔",
  Elephant:   "🐘",
  Flamingo:   "🦩",
  Fox:        "🦊",
  Gecko:      "🦎",
  Giraffe:    "🦒",
  Gorilla:    "🦍",
  Hamster:    "🐹",
  Hedgehog:   "🦔",
  Hyena:      "🐺",
  Iguana:     "🦎",
  Jaguar:     "🐆",
  Jellyfish:  "🪼",
  Kangaroo:   "🦘",
  Kiwi:       "🐦",
  Koala:      "🐨",
  Lemur:      "🐒",
  Leopard:    "🐆",
  Llama:      "🦙",
  Lynx:       "🐱",
  Manatee:    "🐋",
  Meerkat:    "🦡",
  Mongoose:   "🐀",
  Narwhal:    "🦄",
  Numbat:     "🐭",
  Ocelot:     "🐆",
  Octopus:    "🐙",
  Okapi:      "🦒",
  Orca:       "🐋",
  Ostrich:    "🦚",
  Otter:      "🦦",
  Pangolin:   "🦔",
  Parrot:     "🦜",
  Porcupine:  "🦔",
  Quokka:     "🦘",
  Raccoon:    "🦝",
  Rhino:      "🦏",
  Salamander: "🦎",
  Sloth:      "🦥",
  Tapir:      "🐗",
  Tarantula:  "🕷️",
  Toucan:     "🦜",
  Walrus:     "🦭",
  Wombat:     "🦡",
  Zebrafish:  "🐟",
};

// ── Landing: join / reconnect ──────────────────────────────────────────────────

function _showError(elementId, i18nKey) {
  const el = document.getElementById(elementId);
  el.textContent = TRANSLATIONS[currentLang][i18nKey] || i18nKey;
  el.classList.remove("hidden");
}

function _clearErrors() {
  ["join-classroom-error", "join-personal-error"].forEach((id) => {
    document.getElementById(id).classList.add("hidden");
  });
}

async function joinWithClassroomCode() {
  const code = document.getElementById("input-classroom-code").value.trim().toUpperCase();
  if (!code) return;
  _clearErrors();
  try {
    const res = await fetch(`${API_BASE}/student/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ classroom_code: code }),
    });
    if (res.status === 404) { _showError("join-classroom-error", "error_join_classroom"); return; }
    if (res.status === 409) { _showError("join-classroom-error", "error_join_full"); return; }
    if (!res.ok) { _showError("join-classroom-error", "error_network"); return; }
    _storeSession(await res.json());
    renderStudentHome();
  } catch {
    _showError("join-classroom-error", "error_network");
  }
}

async function joinWithPersonalCode() {
  const code = document.getElementById("input-personal-code").value.trim().toUpperCase();
  if (!code) return;
  _clearErrors();
  try {
    const res = await fetch(`${API_BASE}/student/reconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ personal_code: code }),
    });
    if (res.status === 404) { _showError("join-personal-error", "error_join_personal"); return; }
    if (!res.ok) { _showError("join-personal-error", "error_network"); return; }
    _storeSession(await res.json());
    renderStudentHome();
  } catch {
    _showError("join-personal-error", "error_network");
  }
}

async function restoreStudentSession() {
  try {
    const res = await fetch(`${API_BASE}/student/me`, { credentials: "include" });
    if (!res.ok) return false;
    _storeSession(await res.json());
    renderStudentHome();
    return true;
  } catch {
    return false;
  }
}

// ── Student home ───────────────────────────────────────────────────────────────

async function renderStudentHome() {
  document.getElementById("animal-emoji").textContent = ANIMAL_EMOJI[session.animalName] || "🐾";
  document.getElementById("animal-name").textContent = session.animalName;
  document.getElementById("personal-code-display").textContent = session.personalCode;
  document.getElementById("btn-copy-code").onclick = _copyPersonalCode;

  showView("student-home");

  try {
    const res = await fetch(`${API_BASE}/student/activities`, { credentials: "include" });
    if (res.ok) _renderActivityTiles(await res.json());
  } catch {
    // tiles remain empty on network error
  }
}

function _copyPersonalCode() {
  navigator.clipboard.writeText(session.personalCode).then(() => {
    const btn = document.getElementById("btn-copy-code");
    btn.textContent = TRANSLATIONS[currentLang].copied;
    setTimeout(() => { btn.textContent = TRANSLATIONS[currentLang].copy; }, 2000);
  });
}

function _renderActivityTiles(activities) {
  const container = document.getElementById("activity-tiles");
  container.innerHTML = "";
  activities.forEach((a) => {
    const statusKey = a.is_locked ? "status_locked"
      : a.measurement_count > 0 ? "status_in_progress"
      : "status_not_started";
    const statusClass = a.is_locked ? "locked"
      : a.measurement_count > 0 ? "in-progress"
      : "not-started";

    const wrapper = document.createElement("div");
    wrapper.className = "activity-tile-wrapper";

    const tile = document.createElement("button");
    tile.className = "activity-tile";
    tile.innerHTML = `
      <div class="tile-header">
        <span class="tile-number">${a.activity}</span>
        <span class="status-badge ${statusClass}">${TRANSLATIONS[currentLang][statusKey]}</span>
      </div>
      <div class="tile-title">${TRANSLATIONS[currentLang][`activity_${a.activity}_title`]}</div>
    `;
    tile.addEventListener("click", () => openActivity(a.activity));

    const joinBtn = document.createElement("button");
    joinBtn.type = "button";
    joinBtn.className = "tile-join-btn";
    joinBtn.setAttribute("aria-label", TRANSLATIONS[currentLang].join_tile_aria);
    joinBtn.textContent = "🔗";
    joinBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openJoinModal(a.activity);
    });

    wrapper.appendChild(tile);
    wrapper.appendChild(joinBtn);
    container.appendChild(wrapper);
  });
}

// ── Activity view ──────────────────────────────────────────────────────────────

const activityState = {
  activity: null,
  player: null,
  isLocked: false,
  saveTimers: { 1: null, 2: null },
  graph: null,
};

const MIN_ROWS = 12;
const GRAPH_COLOR_P1 = "#2563eb";
const GRAPH_COLOR_P2 = "#f59e0b";

function _isPaired() {
  return activityState.activity >= 3;
}

async function openActivity(activity) {
  if (activityState.graph) {
    activityState.graph.destroy();
    activityState.graph = null;
  }
  activityState.activity = activity;
  activityState.player = 1;
  _cancelPendingSave();

  document.getElementById("activity-title").textContent =
    TRANSLATIONS[currentLang][`activity_${activity}_title`];
  document.getElementById("activity-content").classList.add("hidden");
  document.getElementById("save-indicator").classList.add("hidden");
  document.getElementById("role-toggle").classList.toggle("hidden", activity < 3);

  // The graph needs a visible (laid-out) container to size its canvas, so show the
  // view shell before loading/rendering content.
  showView("student-activity");
  _updateRoleHighlight();
  await _loadAndRenderActivity();
}

function _selectRole(player) {
  activityState.player = player;
  _updateRoleHighlight();
  const descKey = `activity_${activityState.activity}_desc_p${player}`;
  document.getElementById("activity-description").textContent =
    TRANSLATIONS[currentLang][descKey] || "";
}

function _updateRoleHighlight() {
  document.getElementById("btn-role-1").classList.toggle("active", activityState.player === 1);
  document.getElementById("btn-role-2").classList.toggle("active", activityState.player === 2);
  document.getElementById("col-header-p1").classList.toggle("role-highlight", _isPaired() && activityState.player === 1);
  document.getElementById("col-header-p2").classList.toggle("role-highlight", _isPaired() && activityState.player === 2);
}

function _renderParticipants(participants) {
  const el = document.getElementById("activity-participants");
  const others = participants.filter((p) => p.student_id !== session.studentId);
  if (others.length === 0) {
    el.classList.add("hidden");
    return;
  }
  const names = others.map((p) => `${ANIMAL_EMOJI[p.animal_name] || "🐾"} ${p.animal_name}`).join(", ");
  el.textContent = TRANSLATIONS[currentLang].shared_with_label.replace("{names}", names);
  el.classList.remove("hidden");
}

async function _loadAndRenderActivity() {
  const { activity, player } = activityState;
  const descKey = _isPaired()
    ? `activity_${activity}_desc_p${player}`
    : `activity_${activity}_desc`;
  document.getElementById("activity-description").textContent =
    TRANSLATIONS[currentLang][descKey] || "";

  try {
    const res = await fetch(`${API_BASE}/student/activities/${activity}`, {
      credentials: "include",
    });
    if (!res.ok) return;
    const data = await res.json();

    activityState.isLocked = data.is_locked;

    // Lock banner
    document.getElementById("lock-banner").classList.toggle("hidden", !data.is_locked);
    const unlockBtn = document.getElementById("btn-request-unlock");
    if (data.unlock_requested) {
      unlockBtn.textContent = TRANSLATIONS[currentLang].unlock_requested;
      unlockBtn.disabled = true;
    } else {
      unlockBtn.disabled = false;
    }

    // Add-row button: hide when locked
    document.getElementById("btn-add-row").classList.toggle("hidden", data.is_locked);

    // Column headers: solo activities show one generic "dice count" column;
    // paired activities label both columns by player.
    document.getElementById("col-header-p1").textContent = _isPaired()
      ? TRANSLATIONS[currentLang].col_player1
      : TRANSLATIONS[currentLang].col_dice;
    document.getElementById("col-header-p2").classList.toggle("hidden", !_isPaired());

    _renderParticipants(data.participants);

    // Reveal the container before rendering the table/graph — the graph sizes its
    // canvas from the container's layout width, which reads 0 while hidden.
    document.getElementById("activity-content").classList.remove("hidden");

    _renderTable(data.measurements, data.is_locked);
    _renderGraph();
  } catch {
    // content stays hidden on error
  }
}

// ── Decay graph ───────────────────────────────────────────────────────────────

function _axisLabels() {
  return { x: TRANSLATIONS[currentLang].graph_axis_x, y: TRANSLATIONS[currentLang].graph_axis_y };
}

function _columnValues(player) {
  const values = [];
  document.getElementById("measurement-tbody").querySelectorAll("tr").forEach((tr) => {
    const val = tr.querySelector(`.dice-input[data-player="${player}"]`)?.value;
    values.push(val !== "" && val !== undefined ? parseInt(val, 10) : null);
  });
  return values;
}

function _liveGraphData(player) {
  const values = _columnValues(player).filter((v) => v !== null);
  return [100, ...values];
}

function _graphLines() {
  if (!_isPaired()) {
    return [{ data: _liveGraphData(1), color: GRAPH_COLOR_P1, key: "p1" }];
  }
  return [
    { data: _liveGraphData(1), color: GRAPH_COLOR_P1, key: "p1" },
    { data: _liveGraphData(2), color: GRAPH_COLOR_P2, key: "p2" },
  ];
}

function _renderGraph() {
  document.getElementById("graph-legend").classList.toggle("hidden", !_isPaired());
  const lines = _graphLines();
  if (activityState.graph) {
    activityState.graph.update(lines, { axisLabels: _axisLabels() });
  } else {
    activityState.graph = createDecayGraph(document.getElementById("activity-graph"), {
      lines,
      axisLabels: _axisLabels(),
      totalDice: 100,
    });
  }
}

function _renderTable(measurements, isLocked) {
  const tbody = document.getElementById("measurement-tbody");
  tbody.innerHTML = "";
  const paired = _isPaired();
  const p1Values = measurements.filter((m) => m.player === 1).map((m) => m.dice_count);
  const p2Values = paired ? measurements.filter((m) => m.player === 2).map((m) => m.dice_count) : [];
  const rowCount = Math.max(p1Values.length, p2Values.length, MIN_ROWS);
  while (p1Values.length < rowCount) p1Values.push(null);
  while (p2Values.length < rowCount) p2Values.push(null);
  for (let i = 0; i < rowCount; i++) {
    _appendRow(i + 1, { 1: p1Values[i], 2: paired ? p2Values[i] : undefined }, isLocked);
  }
}

function _appendRow(rollNumber, valuesByPlayer, isLocked) {
  const tbody = document.getElementById("measurement-tbody");
  const tr = document.createElement("tr");
  const v1 = valuesByPlayer[1];
  let html = `
    <td class="col-roll">${rollNumber}</td>
    <td><input type="number" class="dice-input" data-player="1" min="0" value="${v1 !== null && v1 !== undefined ? v1 : ""}" ${isLocked ? "disabled" : ""}></td>
  `;
  if (_isPaired()) {
    const v2 = valuesByPlayer[2];
    html += `<td><input type="number" class="dice-input" data-player="2" min="0" value="${v2 !== null && v2 !== undefined ? v2 : ""}" ${isLocked ? "disabled" : ""}></td>`;
  }
  tr.innerHTML = html;
  tr.querySelectorAll(".dice-input").forEach((input) => {
    input.addEventListener("input", () => _onCellChange(input, rollNumber));
  });
  tbody.appendChild(tr);
}

function _lastRowShouldExtend(tr, totalRows) {
  let extend = false;
  tr.querySelectorAll(".dice-input").forEach((inp) => {
    const val = inp.value === "" ? null : parseInt(inp.value, 10);
    if (val !== null && (val > 0 || totalRows < MIN_ROWS)) extend = true;
  });
  return extend;
}

function _onCellChange(input, rollNumber) {
  const tbody = document.getElementById("measurement-tbody");
  const rows = tbody.querySelectorAll("tr");
  const totalRows = rows.length;

  if (rollNumber === totalRows && _lastRowShouldExtend(rows[rows.length - 1], totalRows)) {
    _appendRow(totalRows + 1, {}, activityState.isLocked);
  }
  if (activityState.graph) {
    activityState.graph.update(_graphLines(), { axisLabels: _axisLabels() });
  }
  _scheduleSave(parseInt(input.dataset.player, 10));
}

function _scheduleSave(player) {
  if (activityState.saveTimers[player]) clearTimeout(activityState.saveTimers[player]);
  activityState.saveTimers[player] = setTimeout(() => _save(player), 800);
}

function _cancelPendingSave() {
  [1, 2].forEach((p) => {
    if (activityState.saveTimers[p]) {
      clearTimeout(activityState.saveTimers[p]);
      activityState.saveTimers[p] = null;
    }
  });
}

async function _save(player) {
  activityState.saveTimers[player] = null;
  const rows = [];
  _columnValues(player).forEach((val, i) => {
    if (val !== null) rows.push({ roll_number: i + 1, dice_count: val });
  });

  try {
    const res = await fetch(
      `${API_BASE}/student/activities/${activityState.activity}/measurements`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ player, rows }),
      }
    );
    _showSaveIndicator(res.ok ? "saved" : "save_failed");
  } catch {
    _showSaveIndicator("save_failed");
  }
}

function _showSaveIndicator(key) {
  const el = document.getElementById("save-indicator");
  el.textContent = TRANSLATIONS[currentLang][key];
  el.classList.remove("hidden", "save-ok", "save-err");
  el.classList.add(key === "saved" ? "save-ok" : "save-err");
  setTimeout(() => el.classList.add("hidden"), 2000);
}

async function _requestUnlock() {
  const btn = document.getElementById("btn-request-unlock");
  try {
    const res = await fetch(
      `${API_BASE}/student/activities/${activityState.activity}/request-unlock`,
      { method: "POST", credentials: "include" }
    );
    if (res.ok) {
      btn.textContent = TRANSLATIONS[currentLang].unlock_requested;
      btn.disabled = true;
    }
  } catch {
    // silently fail
  }
}

// ── Join a partner ──────────────────────────────────────────────────────────────

const joinState = {
  scope: null, // an activity number (1-4), or "all"
  queue: [],
  personalCode: null,
  pendingActivity: null,
};

function openJoinModal(scope) {
  joinState.scope = scope;
  document.getElementById("input-join-code").value = "";
  document.getElementById("join-modal-error").classList.add("hidden");
  document.getElementById("modal-join").classList.remove("hidden");
}

function closeJoinModal() {
  document.getElementById("modal-join").classList.add("hidden");
}

function _showJoinError(i18nKey) {
  const el = document.getElementById("join-modal-error");
  el.textContent = TRANSLATIONS[currentLang][i18nKey] || i18nKey;
  el.classList.remove("hidden");
}

async function submitJoinModal() {
  const code = document.getElementById("input-join-code").value.trim().toUpperCase();
  if (!code) return;
  document.getElementById("join-modal-error").classList.add("hidden");

  if (joinState.scope === "all") {
    joinState.queue = [1, 2, 3, 4];
    joinState.personalCode = code;
    await _advanceJoinQueue();
  } else {
    await _joinOneActivity(joinState.scope, code);
  }
}

async function _advanceJoinQueue() {
  if (joinState.queue.length === 0) return;
  const activity = joinState.queue.shift();
  await _joinOneActivity(activity, joinState.personalCode);
}

async function _joinOneActivity(activity, personalCode, mode) {
  try {
    const body = { personal_code: personalCode };
    if (mode) body.mode = mode;
    const res = await fetch(`${API_BASE}/student/activities/${activity}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    if (res.status === 404) { _showJoinError("error_join_personal"); return; }
    if (res.status === 400) { _showJoinError("error_join_invalid"); return; }
    if (res.status === 409) { _showJoinError("error_join_workspace_full"); return; }
    if (!res.ok) { _showJoinError("error_network"); return; }

    const result = await res.json();
    if (result.requires_confirmation) {
      joinState.pendingActivity = activity;
      joinState.personalCode = personalCode;
      closeJoinModal();
      _openJoinConfirmModal(result.own_measurement_count, result.appendable_count);
      return;
    }
    closeJoinModal();
    await _onJoinSuccess(activity);
    await _advanceJoinQueue();
  } catch {
    _showJoinError("error_network");
  }
}

async function _onJoinSuccess(activity) {
  const activityViewOpen = !document.getElementById("view-student-activity").classList.contains("hidden");
  if (activityViewOpen && activityState.activity === activity) {
    await _loadAndRenderActivity();
  }
  const homeViewOpen = !document.getElementById("view-student-home").classList.contains("hidden");
  if (homeViewOpen) {
    await renderStudentHome();
  }
}

function _openJoinConfirmModal(ownCount, appendableCount) {
  const text = TRANSLATIONS[currentLang].join_confirm_text
    .replace("{n}", ownCount)
    .replace("{m}", appendableCount);
  document.getElementById("join-confirm-text").textContent = text;
  document.getElementById("modal-join-confirm").classList.remove("hidden");
}

function closeJoinConfirmModal() {
  document.getElementById("modal-join-confirm").classList.add("hidden");
}

function cancelJoinConfirm() {
  closeJoinConfirmModal();
  joinState.queue = [];
}

async function resolveJoinConfirm(mode) {
  closeJoinConfirmModal();
  await _joinOneActivity(joinState.pendingActivity, joinState.personalCode, mode);
}
