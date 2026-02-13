/* ================================================================
   Canvas Organizer — Frontend Application
   Features: Strips + Tags, Calendar, Grades, Priority Flags
   ================================================================ */

(function () {
  'use strict';

  // ── State ───────────────────────────────────────────────────
  let allAssignments = [];
  let courses = [];
  let grades = [];
  let priorities = {};
  let courseShadeMap = {};
  let activeTab = 'today';
  let calendarMonth = new Date().getMonth();
  let calendarYear = new Date().getFullYear();

  // ── DOM refs ────────────────────────────────────────────────
  const $status        = document.getElementById('connection-status');
  const $userName      = document.getElementById('user-name');
  const $syncBtn       = document.getElementById('sync-btn');
  const $addBtn        = document.getElementById('add-btn');
  const $modal         = document.getElementById('modal-overlay');
  const $modalClose    = document.getElementById('modal-close');
  const $modalCancel   = document.getElementById('modal-cancel');
  const $addForm       = document.getElementById('add-form');
  const $list          = document.getElementById('assignment-list');
  const $courseList     = document.getElementById('course-list');
  const $gradesList    = document.getElementById('grades-list');
  const $calendarSect  = document.getElementById('calendar-section');
  const $loading       = document.getElementById('loading-state');
  const $empty         = document.getElementById('empty-state');
  const $statToday     = document.getElementById('stat-due-today');
  const $statWeek      = document.getElementById('stat-due-week');
  const $statUpcoming  = document.getElementById('stat-upcoming');
  const $statSubmitted = document.getElementById('stat-submitted');

  // ── Helpers ─────────────────────────────────────────────────
  function todayStart()  { const d = new Date(); d.setHours(0,0,0,0); return d; }
  function todayEnd()    { const d = new Date(); d.setHours(23,59,59,999); return d; }
  function weekEnd()     { const d = todayEnd(); d.setDate(d.getDate() + (7 - d.getDay())); return d; }

  function formatDate(iso) {
    if (!iso) return 'No due date';
    const d = new Date(iso);
    const now = new Date();
    const diff = d - now;
    const opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    const dateStr = d.toLocaleDateString('en-US', opts);
    const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (diff < 0 && diff > -86400000) return 'Today at ' + timeStr;
    if (diff >= 0 && diff < 86400000)  return 'Today at ' + timeStr;
    if (diff >= 86400000 && diff < 172800000) return 'Tomorrow at ' + timeStr;
    return dateStr + ' at ' + timeStr;
  }

  function formatDateGroup(iso) {
    if (!iso) return 'No Due Date';
    const d = new Date(iso);
    const today = todayStart();
    const diff = Math.floor((d - today) / 86400000);
    if (diff < 0)  return 'Overdue';
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff <= 6)  return d.toLocaleDateString('en-US', { weekday: 'long' });
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  function shadeClass(courseName) {
    if (courseShadeMap[courseName] !== undefined) return courseShadeMap[courseName];
    const idx = Object.keys(courseShadeMap).length % 8;
    courseShadeMap[courseName] = idx;
    return idx;
  }

  const shadeColorMap = {
    0: '#000', 1: '#404040', 2: '#737373', 3: '#a3a3a3',
    4: '#525252', 5: '#606060', 6: '#333', 7: '#d4d4d4',
  };

  function statusLabel(s) {
    return { not_started: 'Not Started', in_progress: 'In Progress', submitted: 'Submitted' }[s] || s;
  }

  function priorityLabel(p) {
    return { none: 'Flag', low: 'Low', medium: 'Med', high: 'High' }[p] || 'Flag';
  }

  function isOverdue(a) {
    if (!a.dueAt) return false;
    return new Date(a.dueAt) < new Date() && a.status !== 'submitted';
  }

  function getPriority(a) {
    return priorities[a.id] || a.priority || 'none';
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function sep() {
    return el('span', 'meta-sep', '\u00b7');
  }

  // ── API calls ───────────────────────────────────────────────
  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    return res.json();
  }

  async function checkConnection() {
    try {
      const data = await api('/status');
      if (data.connected) {
        $status.textContent = 'Connected';
        $status.className = 'status-badge connected';
        $userName.textContent = data.user;
      } else {
        $status.textContent = 'Disconnected';
        $status.className = 'status-badge disconnected';
        $userName.textContent = '';
      }
      return data.connected;
    } catch {
      $status.textContent = 'Offline';
      $status.className = 'status-badge disconnected';
      return false;
    }
  }

  async function loadCourses() {
    try { courses = await api('/courses'); } catch { courses = []; }
  }

  async function loadAssignments() {
    try { allAssignments = await api('/assignments'); } catch { allAssignments = []; }
  }

  async function loadGrades() {
    try { grades = await api('/grades'); } catch { grades = []; }
  }

  async function loadPriorities() {
    try { priorities = await api('/priorities'); } catch { priorities = {}; }
  }

  // ── Stats ───────────────────────────────────────────────────
  function updateStats() {
    const now = new Date();
    const today = todayEnd();
    const week = weekEnd();
    let dueToday = 0, dueWeek = 0, upcoming = 0, submitted = 0;

    for (const a of allAssignments) {
      if (a.status === 'submitted') { submitted++; continue; }
      if (!a.dueAt) { upcoming++; continue; }
      const d = new Date(a.dueAt);
      if (d <= today) dueToday++;
      if (d <= week)  dueWeek++;
      if (d > now)    upcoming++;
    }

    $statToday.textContent     = dueToday;
    $statWeek.textContent      = dueWeek;
    $statUpcoming.textContent  = upcoming;
    $statSubmitted.textContent = submitted;
  }

  // ── Filtering ───────────────────────────────────────────────
  function filterAssignments(tab) {
    const now = new Date();
    const today = todayEnd();
    const week = weekEnd();

    return allAssignments
      .filter((a) => {
        if (tab === 'today') {
          if (!a.dueAt) return false;
          const d = new Date(a.dueAt);
          return d <= today || (d < now && a.status !== 'submitted');
        }
        if (tab === 'week') {
          if (!a.dueAt) return false;
          return new Date(a.dueAt) <= week;
        }
        return a.status !== 'submitted';
      })
      .sort((a, b) => {
        // High-priority items first within same date group
        const pa = { high: 0, medium: 1, low: 2, none: 3 }[getPriority(a)] ?? 3;
        const pb = { high: 0, medium: 1, low: 2, none: 3 }[getPriority(b)] ?? 3;
        if (!a.dueAt && !b.dueAt) return pa - pb;
        if (!a.dueAt) return 1;
        if (!b.dueAt) return -1;
        const dateDiff = new Date(a.dueAt) - new Date(b.dueAt);
        if (dateDiff !== 0) return dateDiff;
        return pa - pb;
      });
  }

  // ── Render: Assignment List ─────────────────────────────────
  function renderAssignments() {
    $list.querySelectorAll('.date-header, .assignment-card').forEach(e => e.remove());

    // Hide all panels first
    $list.classList.add('hidden');
    $courseList.classList.add('hidden');
    $gradesList.classList.add('hidden');
    $calendarSect.classList.add('hidden');

    if (activeTab === 'courses')  { renderCourses();  $courseList.classList.remove('hidden');  hideLoadingEmpty(); return; }
    if (activeTab === 'grades')   { renderGrades();    $gradesList.classList.remove('hidden'); hideLoadingEmpty(); return; }
    if (activeTab === 'calendar') { renderCalendar();  $calendarSect.classList.remove('hidden'); hideLoadingEmpty(); return; }

    $list.classList.remove('hidden');
    const items = filterAssignments(activeTab);

    $loading.classList.add('hidden');
    if (items.length === 0) { $empty.classList.remove('hidden'); return; }
    $empty.classList.add('hidden');

    let lastGroup = null;
    for (const a of items) {
      const group = formatDateGroup(a.dueAt);
      if (group !== lastGroup) {
        $list.appendChild(el('div', 'date-header', group));
        lastGroup = group;
      }
      $list.appendChild(createCard(a));
    }
  }

  function hideLoadingEmpty() {
    $loading.classList.add('hidden');
    $empty.classList.add('hidden');
  }

  // ── Render: Assignment Card ─────────────────────────────────
  function createCard(a) {
    const card = el('div', 'assignment-card' + (isOverdue(a) ? ' overdue' : ''));
    const shade = shadeClass(a.courseName);

    // Strip
    const strip = el('div', 'course-strip shade-' + shade);

    // Body
    const body = el('div', 'assignment-body');

    // Title row (title + course tag)
    const titleRow = el('div', 'assignment-title-row');

    let title;
    if (a.htmlUrl) {
      title = document.createElement('a');
      title.href = a.htmlUrl;
      title.target = '_blank';
      title.rel = 'noopener';
    } else {
      title = document.createElement('span');
    }
    title.className = 'assignment-title';
    title.textContent = a.name;
    titleRow.appendChild(title);

    // Course code tag
    const tagText = a.courseCode || a.courseName;
    if (tagText) {
      const tag = el('span', 'course-tag', tagText);
      titleRow.appendChild(tag);
    }

    body.appendChild(titleRow);

    // Meta line
    const meta = el('div', 'assignment-meta');
    meta.appendChild(el('span', '', formatDate(a.dueAt)));

    if (a.source === 'manual') {
      meta.appendChild(sep());
      meta.appendChild(el('span', 'badge-manual', 'Manual'));
    }

    if (isOverdue(a)) {
      meta.appendChild(sep());
      meta.appendChild(el('span', 'overdue-tag', 'Overdue'));
    }

    body.appendChild(meta);

    if (a.description) {
      body.appendChild(el('div', 'assignment-notes', a.description));
    }

    // Right side
    const right = el('div', 'assignment-right');

    // Priority flag
    const pri = getPriority(a);
    const priEl = el('span', 'priority-flag priority-' + pri, priorityLabel(pri));
    priEl.title = 'Click to change priority';
    priEl.addEventListener('click', () => cyclePriority(a, priEl));
    right.appendChild(priEl);

    if (a.pointsPossible) {
      right.appendChild(el('span', 'assignment-points', a.pointsPossible + ' pts'));
    }

    const statusEl = el('span', 'assignment-status status-' + a.status, statusLabel(a.status));
    if (a.source === 'manual') {
      statusEl.style.cursor = 'pointer';
      statusEl.title = 'Click to change status';
      statusEl.addEventListener('click', () => cycleStatus(a, statusEl));
    }
    right.appendChild(statusEl);

    card.appendChild(strip);
    card.appendChild(body);
    card.appendChild(right);
    return card;
  }

  async function cyclePriority(a, elem) {
    const order = ['none', 'low', 'medium', 'high'];
    const current = getPriority(a);
    const next = order[(order.indexOf(current) + 1) % order.length];

    await api('/assignments/' + a.id + '/priority', {
      method: 'PUT',
      body: JSON.stringify({ priority: next }),
    });

    priorities[a.id] = next;
    elem.className = 'priority-flag priority-' + next;
    elem.textContent = priorityLabel(next);
  }

  async function cycleStatus(a, elem) {
    const order = ['not_started', 'in_progress', 'submitted'];
    const next = order[(order.indexOf(a.status) + 1) % order.length];

    await api('/assignments/manual/' + a.id, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });

    a.status = next;
    elem.className = 'assignment-status status-' + next;
    elem.textContent = statusLabel(next);
    updateStats();
  }

  // ── Render: Grades ──────────────────────────────────────────
  function renderGrades() {
    $gradesList.innerHTML = '';

    if (grades.length === 0) {
      $gradesList.innerHTML = '<div class="empty-state"><p>No grade data available.</p></div>';
      return;
    }

    for (const g of grades) {
      const card = el('div', 'grade-card');
      const shade = shadeClass(g.name);

      const dot = el('div', 'grade-dot');
      dot.style.background = shadeColorMap[shade] || '#000';

      const info = el('div', 'grade-info');
      info.appendChild(el('div', 'grade-course', g.name));
      if (g.code) info.appendChild(el('div', 'grade-code', g.code));

      // Progress bar
      const barWrap = el('div', 'grade-bar-wrap');
      const bar = el('div', 'grade-bar');
      const pct = g.currentScore ?? g.finalScore ?? 0;
      bar.style.width = pct + '%';
      barWrap.appendChild(bar);
      info.appendChild(barWrap);

      const score = el('div', 'grade-score');
      score.appendChild(el('div', 'grade-percent', pct !== null ? pct.toFixed(1) + '%' : '—'));
      const letterText = g.currentGrade || g.finalGrade || '';
      if (letterText) score.appendChild(el('div', 'grade-letter', letterText));

      card.appendChild(dot);
      card.appendChild(info);
      card.appendChild(score);
      $gradesList.appendChild(card);
    }
  }

  // ── Render: Calendar ────────────────────────────────────────
  function renderCalendar() {
    $calendarSect.innerHTML = '';

    // Header with nav
    const header = el('div', 'calendar-header');
    const monthNames = ['January','February','March','April','May','June',
                        'July','August','September','October','November','December'];
    header.appendChild(el('div', 'calendar-title', monthNames[calendarMonth] + ' ' + calendarYear));

    const nav = el('div', 'calendar-nav');
    const prevBtn = document.createElement('button');
    prevBtn.innerHTML = '&#8249;';
    prevBtn.addEventListener('click', () => { calendarMonth--; if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; } renderCalendar(); });

    const todayBtn = document.createElement('button');
    todayBtn.textContent = '\u2022';
    todayBtn.title = 'Go to today';
    todayBtn.addEventListener('click', () => { calendarMonth = new Date().getMonth(); calendarYear = new Date().getFullYear(); renderCalendar(); });

    const nextBtn = document.createElement('button');
    nextBtn.innerHTML = '&#8250;';
    nextBtn.addEventListener('click', () => { calendarMonth++; if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; } renderCalendar(); });

    nav.appendChild(prevBtn);
    nav.appendChild(todayBtn);
    nav.appendChild(nextBtn);
    header.appendChild(nav);
    $calendarSect.appendChild(header);

    // Grid
    const grid = el('div', 'calendar-grid');
    const dayLabels = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    dayLabels.forEach(d => grid.appendChild(el('div', 'calendar-day-label', d)));

    // Compute days
    const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const daysInPrev = new Date(calendarYear, calendarMonth, 0).getDate();
    const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;

    const today = new Date();
    const todayStr = today.getFullYear() + '-' + String(today.getMonth()+1).padStart(2,'0') + '-' + String(today.getDate()).padStart(2,'0');

    // Index assignments by date string
    const assignmentsByDate = {};
    for (const a of allAssignments) {
      if (!a.dueAt) continue;
      const d = new Date(a.dueAt);
      const key = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
      if (!assignmentsByDate[key]) assignmentsByDate[key] = [];
      assignmentsByDate[key].push(a);
    }

    for (let i = 0; i < totalCells; i++) {
      const cell = el('div', 'calendar-cell');
      let day, month = calendarMonth, year = calendarYear;

      if (i < firstDay) {
        day = daysInPrev - firstDay + i + 1;
        month = calendarMonth - 1;
        if (month < 0) { month = 11; year--; }
        cell.classList.add('other-month');
      } else if (i >= firstDay + daysInMonth) {
        day = i - firstDay - daysInMonth + 1;
        month = calendarMonth + 1;
        if (month > 11) { month = 0; year++; }
        cell.classList.add('other-month');
      } else {
        day = i - firstDay + 1;
      }

      const dateKey = year + '-' + String(month+1).padStart(2,'0') + '-' + String(day).padStart(2,'0');
      if (dateKey === todayStr) cell.classList.add('today');

      cell.appendChild(el('div', 'calendar-date', String(day)));

      const dayAssignments = assignmentsByDate[dateKey];
      if (dayAssignments && dayAssignments.length > 0) {
        const dotRow = el('div', 'calendar-dot-row');
        const shown = Math.min(dayAssignments.length, 5);
        for (let j = 0; j < shown; j++) {
          const dot = el('div', 'calendar-assignment-dot');
          if (dayAssignments[j].status === 'submitted') dot.classList.add('submitted');
          dotRow.appendChild(dot);
        }
        cell.appendChild(dotRow);
        if (dayAssignments.length > 1) {
          cell.appendChild(el('div', 'calendar-count', dayAssignments.length + ' due'));
        }
      }

      grid.appendChild(cell);
    }

    $calendarSect.appendChild(grid);
  }

  // ── Render: Courses ─────────────────────────────────────────
  function renderCourses() {
    $courseList.innerHTML = '';
    if (courses.length === 0) {
      $courseList.innerHTML = '<div class="empty-state"><p>No courses found.</p></div>';
      return;
    }

    for (const c of courses) {
      const card = el('div', 'course-card');
      const shade = shadeClass(c.name);

      const header = el('div', 'course-card-header');
      const dot = el('div', 'course-dot');
      dot.style.background = shadeColorMap[shade] || '#000';
      header.appendChild(dot);
      header.appendChild(el('span', 'course-card-name', c.name));
      card.appendChild(header);

      if (c.code) card.appendChild(el('div', 'course-card-code', c.code));

      const count = allAssignments.filter(a => a.courseName === c.name && a.status !== 'submitted').length;
      card.appendChild(el('div', 'course-card-stat', count + ' assignment' + (count !== 1 ? 's' : '') + ' remaining'));

      // Show grade if available
      const grade = grades.find(g => g.courseId === c.id);
      if (grade && grade.currentScore !== null) {
        const gradeText = grade.currentScore.toFixed(1) + '%' + (grade.currentGrade ? ' (' + grade.currentGrade + ')' : '');
        card.appendChild(el('div', 'course-card-stat', 'Grade: ' + gradeText));
      }

      $courseList.appendChild(card);
    }
  }

  // ── Tab switching ───────────────────────────────────────────
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      renderAssignments();
    });
  });

  // ── Modal ───────────────────────────────────────────────────
  function openModal()  { $modal.classList.remove('hidden'); }
  function closeModal() { $modal.classList.add('hidden'); $addForm.reset(); }

  $addBtn.addEventListener('click', openModal);
  $modalClose.addEventListener('click', closeModal);
  $modalCancel.addEventListener('click', closeModal);
  $modal.addEventListener('click', (e) => { if (e.target === $modal) closeModal(); });

  $addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name     = document.getElementById('input-name').value.trim();
    const course   = document.getElementById('input-course').value.trim();
    const due      = document.getElementById('input-due').value;
    const priority = document.getElementById('input-priority').value;
    const notes    = document.getElementById('input-notes').value.trim();

    if (!name) return;

    const result = await api('/assignments/manual', {
      method: 'POST',
      body: JSON.stringify({
        name,
        course: course || undefined,
        dueAt: due ? new Date(due).toISOString() : undefined,
        priority: priority || 'none',
        notes: notes || undefined,
      }),
    });

    allAssignments.push(result);
    if (priority && priority !== 'none') priorities[result.id] = priority;
    closeModal();
    updateStats();
    renderAssignments();
  });

  // ── Sync ────────────────────────────────────────────────────
  async function sync() {
    $loading.classList.remove('hidden');
    $empty.classList.add('hidden');
    $list.querySelectorAll('.date-header, .assignment-card').forEach(e => e.remove());

    $syncBtn.disabled = true;
    $syncBtn.querySelector('.btn-icon').style.animation = 'spin .7s linear infinite';

    await checkConnection();
    await Promise.all([loadCourses(), loadAssignments(), loadGrades(), loadPriorities()]);

    $syncBtn.disabled = false;
    $syncBtn.querySelector('.btn-icon').style.animation = '';

    updateStats();
    renderAssignments();
  }

  $syncBtn.addEventListener('click', sync);

  // ── Keyboard shortcuts ──────────────────────────────────────
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if ((e.metaKey || e.ctrlKey) && e.key === 'n') { e.preventDefault(); openModal(); }
  });

  // ── Init ────────────────────────────────────────────────────
  sync();
})();
