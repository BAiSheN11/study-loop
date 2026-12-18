/* ============================================================
   Study Loop — Lecturer Meeting Notes
   Vanilla JS, no build step. All data lives in localStorage
   on this device. Backup files are JSON the user controls.
   ============================================================ */

(function () {
  'use strict';

  // ---------- Constants ----------
  var STORAGE_KEY = 'studyloop.data.v1';
  var DUE_SOON_DAYS = 3;
  var SUBTITLES = {
    dashboard: 'Your improvement loop at a glance',
    meetings: 'Meeting notes by date',
    plan: 'Improvement actions',
    checkins: 'Progress history',
    settings: 'Backup & storage',
    suggest: 'Review suggested actions'
  };

  // ----- On-device auto-planning engine vocabulary -----
  // Words/phrases that indicate a feedback point is an actionable instruction.
  var ACTION_CUES = [
    'should', 'must', 'need to', 'needs to', 'have to', 'has to', 'ought to',
    'improve', 'fix', 'add', 'include', 'clarify', 'revise', 'rewrite', 'remove',
    'reduce', 'increase', 'ensure', 'make sure', 'remember', 'avoid', 'consider',
    'update', 'expand', 'strengthen', 'explain', 'provide', 'support', 'cite',
    'review', 'practice', 'prepare', 'develop', 'reorganize', 'simplify', 'check',
    'replace', 'incorporate', 'address', 'refine', 'complete', 'finish', 'define',
    'justify', 'verify', 'submit', 'focus', 'align', 'integrate'
  ];
  // Weakness patterns that imply a corrective action even without an imperative.
  var NEGATIVE_CUES = [
    'missing', 'lacks', 'lack of', 'too vague', 'too weak', 'too long',
    'unclear', 'weak', 'insufficient', 'not enough', 'no clear', 'vague',
    'incomplete', 'hard to follow', 'confusing'
  ];

  // ---------- State ----------
  var state = loadState();

  function emptyState() {
    return { meetings: [], actions: [], checkins: [], version: 1 };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      var parsed = JSON.parse(raw);
      // Defensive defaults so older/partial backups never break rendering
      return {
        meetings: parsed.meetings || [],
        actions: parsed.actions || [],
        checkins: parsed.checkins || [],
        version: parsed.version || 1
      };
    } catch (err) {
      console.error('Could not read saved data:', err);
      return emptyState();
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // ---------- Small utilities ----------
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function todayStr() {
    var d = new Date();
    return toDateInput(d);
  }

  function toDateInput(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function fmtDate(s) {
    if (!s) return '';
    var parts = s.split('-');
    if (parts.length !== 3) return s;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
  }

  // Whole-day difference: due - today (positive = in the future)
  function daysUntil(dateStr) {
    if (!dateStr) return null;
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var parts = dateStr.split('-');
    var due = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return Math.round((due - today) / 86400000);
  }

  // Add whole days to a YYYY-MM-DD string (or today) and return YYYY-MM-DD.
  function addDays(dateStr, n) {
    var base;
    if (dateStr) {
      var p = dateStr.split('-');
      base = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    } else {
      base = new Date();
    }
    base.setDate(base.getDate() + n);
    return toDateInput(base);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Collapse a title to a comparable key for duplicate detection.
  function normTitle(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function findMeeting(id) {
    for (var i = 0; i < state.meetings.length; i++) {
      if (state.meetings[i].id === id) return state.meetings[i];
    }
    return null;
  }

  function findAction(id) {
    for (var i = 0; i < state.actions.length; i++) {
      if (state.actions[i].id === id) return state.actions[i];
    }
    return null;
  }

  function checkinsFor(actionId) {
    return state.checkins
      .filter(function (c) { return c.actionId === actionId; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  // Due-soon / overdue classification for open actions
  function dueInfo(action) {
    var n = daysUntil(action.dueDate);
    if (n === null) return { cls: 'neutral', label: 'No due date' };
    if (n < 0) return { cls: 'overdue', label: 'Overdue by ' + Math.abs(n) + 'd' };
    if (n === 0) return { cls: 'due-soon', label: 'Due today' };
    if (n <= DUE_SOON_DAYS) return { cls: 'due-soon', label: 'Due in ' + n + 'd' };
    return { cls: 'open', label: 'Due in ' + n + 'd' };
  }

  function openActions() {
    return state.actions.filter(function (a) { return a.status !== 'done'; });
  }
  function doneActions() {
    return state.actions.filter(function (a) { return a.status === 'done'; });
  }

  // ---------- Toast ----------
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  // ---------- Router ----------
  var viewEl = document.getElementById('view');

  function currentRoute() {
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('/');
    return { name: parts[0] || 'dashboard', rest: parts.slice(1) };
  }

  function navigate(path) { location.hash = '#/' + path; }

  function render() {
    var route = currentRoute();
    var name = route.name;
    if (!SUBTITLES[name]) { name = 'dashboard'; }
    document.getElementById('topbar-sub').textContent = SUBTITLES[name];

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });

    if (name === 'dashboard') return renderDashboard();
    if (name === 'meetings') return renderMeetings(route.rest[0]);
    if (name === 'plan') return renderPlan(route.rest[0]);
    if (name === 'checkins') return renderCheckins();
    if (name === 'settings') return renderSettings();
    if (name === 'suggest') return renderSuggestions(route.rest[0]);
  }

  window.addEventListener('hashchange', render);

  // ============================================================
  // VIEW: Dashboard
  // ============================================================
  function renderDashboard() {
    var oa = openActions();
    var overdue = oa.filter(function (a) { return a.dueDate && daysUntil(a.dueDate) < 0; });
    var dueSoon = oa.filter(function (a) {
      var n = daysUntil(a.dueDate);
      return n !== null && n >= 0 && n <= DUE_SOON_DAYS;
    });
    var questions = state.meetings
      .filter(function (m) { return m.question && m.question.trim(); })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; })
      .slice(0, 5);

    var html = ''
      + '<div class="stat-grid">'
      + statTile('tone-primary', oa.length, 'Open actions')
      + statTile('tone-danger', overdue.length, 'Overdue')
      + statTile('tone-warn', dueSoon.length, 'Due within ' + DUE_SOON_DAYS + ' days')
      + statTile('tone-success', state.meetings.length, 'Meetings saved')
      + '</div>';

    html += '<p class="section-title">Carried forward to next meeting</p>';
    if (oa.length === 0) {
      html += '<div class="empty"><span class="big">&#10003;</span>No open actions. Add one from the Plan tab after a meeting.</div>';
    } else {
      var sorted = oa.slice().sort(function (a, b) {
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate < b.dueDate ? -1 : 1;
      });
      html += sorted.map(actionCard).join('');
    }

    if (questions.length) {
      html += '<p class="section-title">Questions for the next meeting</p>';
      html += questions.map(function (m) {
        return '<div class="card"><div class="meta-row"><span class="pill">' + esc(m.course || 'Course') + '</span>'
          + '<span>' + esc(fmtDate(m.date)) + '</span></div>'
          + '<div class="question-block"><b>Ask:</b> ' + esc(m.question) + '</div></div>';
      }).join('');
    }

    viewEl.innerHTML = html;
  }

  function statTile(tone, num, lb) {
    return '<div class="stat ' + tone + '"><div class="num">' + num + '</div><div class="lb">' + lb + '</div></div>';
  }

  // ============================================================
  // VIEW: Meetings (list + add/edit form)
  // ============================================================
  function renderMeetings(id) {
    if (id === 'new') return meetingForm(null);
    if (id) {
      var m = findMeeting(id);
      if (m) return meetingForm(m);
    }
    var html = '<a class="btn btn-primary" href="#/meetings/new" style="margin-bottom:14px;display:flex;">+ New meeting note</a>';
    if (!state.meetings.length) {
      html += '<div class="empty"><span class="big">&#9998;</span>No meetings yet. Tap “New meeting note” after a lecturer meeting.</div>';
      viewEl.innerHTML = html;
      return;
    }
    var sorted = state.meetings.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    html += sorted.map(function (m) {
      var linked = state.actions.filter(function (a) { return a.meetingId === m.id; }).length;
      return '<div class="card"><div class="meta-row">'
        + '<span class="pill">' + esc(m.course || 'No course') + '</span>'
        + '<span>' + esc(fmtDate(m.date)) + '</span></div>'
        + '<h3>' + esc(m.lecturer || 'Lecturer') + '</h3>'
        + (m.feedback ? '<div class="feedback-block">' + esc(m.feedback) + '</div>' : '<p class="muted">No feedback recorded</p>')
        + (m.question ? '<div class="question-block"><b>Next time:</b> ' + esc(m.question) + '</div>' : '')
        + (m.nextMeetingDate ? '<p class="muted" style="margin-top:8px;">Next meeting: <b style="color:var(--ink)">' + esc(fmtDate(m.nextMeetingDate)) + '</b></p>' : '')
        + '<div class="badge-row"><span class="badge neutral">' + linked + ' linked action' + (linked === 1 ? '' : 's') + '</span></div>'
        + '<div class="btn-row"><a class="btn btn-primary btn-sm" href="#/suggest/' + encodeURIComponent(m.id) + '">Suggest actions</a>'
        + '<a class="btn btn-ghost btn-sm" href="#/meetings/' + encodeURIComponent(m.id) + '">Edit</a>'
        + '<button class="btn btn-danger btn-sm" data-delete-meeting="' + esc(m.id) + '">Delete</button></div>'
        + '</div>';
    }).join('');
    viewEl.innerHTML = html;
  }

  function meetingForm(m) {
    var isEdit = !!m;
    viewEl.innerHTML =
      '<form class="card" data-meeting-form="' + (isEdit ? esc(m.id) : 'new') + '">'
      + '<h2>' + (isEdit ? 'Edit meeting note' : 'New meeting note') + '</h2>'
      + field('Date', '<input type="date" name="date" required value="' + esc(m ? m.date : todayStr()) + '">')
      + field('Course', '<input type="text" name="course" placeholder="e.g. Digital Transformation" value="' + esc(m ? m.course : '') + '">')
      + field('Lecturer', '<input type="text" name="lecturer" placeholder="Lecturer name" value="' + esc(m ? m.lecturer : '') + '">')
      + field('Feedback given', '<textarea name="feedback" placeholder="What did the lecturer say? Strengths, weaknesses, corrections...">' + esc(m ? m.feedback : '') + '</textarea>')
      + field('Question for next time', '<textarea name="question" placeholder="A question or point to review at the next meeting">' + esc(m ? m.question : '') + '</textarea>')
      + field('Next meeting date (used for suggested due dates)', '<input type="date" name="nextMeetingDate" value="' + esc(m ? m.nextMeetingDate : '') + '">')
      + '<div class="btn-row"><button class="btn btn-primary" type="submit">' + (isEdit ? 'Save changes' : 'Save meeting') + '</button>'
      + '<a class="btn btn-ghost" href="#/meetings">Cancel</a></div>'
      + '</form>';
  }

  function field(label, inner) {
    return '<label class="field"><span>' + label + '</span>' + inner + '</label>';
  }

  // ============================================================
  // AUTO-PLANNING ENGINE (runs fully on-device, no network)
  // ============================================================

  // Split feedback into candidate text units. Bullet/numbered lists are
  // treated as units; plain paragraphs are split into sentences.
  function feedbackUnits(text) {
    var raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) return [];
    var units = [];

    if (raw.indexOf('\n') !== -1) {
      var lines = raw.split('\n');
      lines.forEach(function (line) {
        var clean = line.trim()
          .replace(/^[-*•●◦‣]+\s*/, '')          // dash/bullet markers
          .replace(/^\d+[.)]\s*/, '');             // numbered markers
        if (clean) units.push(clean);
      });
    } else {
      var parts = raw.match(/[^.!?]+[.!?]?/g) || [];
      parts.forEach(function (s) {
        var clean = s.trim();
        if (clean) units.push(clean);
      });
    }
    return units;
  }

  function hasCue(text, cues) {
    var lower = text.toLowerCase();
    for (var i = 0; i < cues.length; i++) {
      if (lower.indexOf(cues[i]) !== -1) return true;
    }
    return false;
  }

  // Final polish: capitalize, drop trailing punctuation, truncate.
  function finalizeTitle(t) {
    t = t.trim().replace(/[.,;:!?]+$/, '').trim();
    if (!t) return '';
    t = t.charAt(0).toUpperCase() + t.slice(1);
    if (t.length > 80) {
      t = t.slice(0, 79);
      var cut = t.lastIndexOf(' ');
      if (cut > 40) t = t.slice(0, cut);
    }
    return t;
  }

  // Strip weak subjects/modals so the title starts with a real verb.
  function cleanTitle(unit, negativeHit) {
    var t = unit.trim();
    var m;

    // Dedicated rewrites for common weakness sentence shapes (run first,
    // while the subject of the sentence is still intact).
    if ((m = t.match(/^(.*?)\s+lacks?\s+(.*)$/i))) {
      var obj = m[2].replace(/[.,;:!?]+$/, '').trim();
      var subjL = m[1].trim().replace(/^The\s+/i, 'the ');
      if (!/^the\s+/i.test(subjL)) subjL = 'the ' + subjL;
      return finalizeTitle('Add ' + obj + ' to ' + subjL);
    }
    if ((m = t.match(/^(.*?)\s+(?:is|are|seems?)\s+(too\s+\w+|unclear|vague|weak|confusing|incomplete|hard to follow)\b.*$/i))) {
      var verb = /vague|unclear|confusing|hard/.test(m[2].toLowerCase()) ? 'Clarify ' : 'Strengthen ';
      var subjI = m[1].trim().replace(/^The\s+/i, 'the ');
      if (!/^the\s+/i.test(subjI)) subjI = 'the ' + subjI;
      return finalizeTitle(verb + subjI);
    }
    if ((m = t.match(/^missing\s+(.*)$/i))) {
      return finalizeTitle('Provide ' + m[1]);
    }

    // Strip person subjects and weak modals (but keep real subjects like
    // "the conclusion" — the weakness rewrites above handle those).
    var starter = /^(please|you|i|we|they|he|she|your)\s+/i;
    var modal = /^(really|just|also|still|then|need|needs|should|must|have|has|ought|to|will|would|could|can|try|tried|want|wanted)\s+(to\s+)?/i;
    for (var i = 0; i < 4; i++) {
      var before = t;
      t = t.replace(starter, '').replace(modal, '');
      if (t === before) break;
    }

    // "make sure (that) ..." becomes an explicit Ensure action.
    t = t.replace(/^make\s+sure\s+(that\s+)?/i, 'Ensure ');

    t = t.replace(/[.,;:!?]+$/, '').trim();

    // Remaining negative patterns without a clear verb get a corrective verb.
    if (negativeHit && !hasCue(t, ACTION_CUES)) {
      if (/^(no|lack of)/i.test(t)) t = 'Provide ' + t.replace(/^(no|lack of)\s+/i, '');
      else t = 'Improve ' + t;
    }
    return finalizeTitle(t);
  }

  // Build suggestion candidates for a meeting. Returns objects shaped
  // like actions but ephemeral, with an acceptance flag for the review UI.
  function buildSuggestions(meeting) {
    var units = feedbackUnits(meeting.feedback);
    var seen = {};
    var suggestions = [];

    // Default due date: next meeting if set and still in the future,
    // otherwise one week after the meeting (or one week from today).
    var defaultDue = null;
    if (meeting.nextMeetingDate && daysUntil(meeting.nextMeetingDate) >= 0) {
      defaultDue = meeting.nextMeetingDate;
    } else {
      var fallback = addDays(meeting.date, 7);
      defaultDue = daysUntil(fallback) >= 0 ? fallback : addDays(null, 7);
    }

    units.forEach(function (unit) {
      if (unit.length < 10 || !/[a-zA-Z]/.test(unit)) return;
      if (unit.trim().indexOf('?') === unit.trim().length - 1) return; // questions belong elsewhere

      var actionHit = hasCue(unit, ACTION_CUES);
      var negativeHit = hasCue(unit, NEGATIVE_CUES);
      var isListLine = /^[-*•●◦‣]|\n/.test(unit) || unit !== unit.replace(/^\d+[.)]\s*/, '');
      if (!actionHit && !negativeHit && !isListLine) return;

      var title = cleanTitle(unit, negativeHit);
      if (!title) return;
      var key = normTitle(title);

      // Dedupe within this scan and against actions already in the plan.
      if (seen[key]) return;
      var already = state.actions.some(function (a) { return normTitle(a.title) === key; });
      if (already) return;
      seen[key] = true;

      suggestions.push({
        title: title,
        dueDate: defaultDue,
        successCheck: 'Lecturer confirms improvement at the next meeting'
      });
    });
    return suggestions;
  }

  // ============================================================
  // VIEW: Suggestion review (accept / edit / discard before planning)
  // ============================================================
  function renderSuggestions(meetingId) {
    var meeting = findMeeting(meetingId);
    if (!meeting) { navigate('meetings'); return; }
    var suggestions = buildSuggestions(meeting);

    if (!suggestions.length) {
      viewEl.innerHTML =
        '<div class="empty"><span class="big">&#128161;</span>No new action candidates found in this feedback. Add more detail (or use bullet points) and re-scan, or create an action manually.</div>'
        + '<div class="btn-row" style="margin-top:14px;">'
        + '<a class="btn btn-ghost" href="#/meetings/' + encodeURIComponent(meeting.id) + '">Edit note</a>'
        + '<a class="btn btn-primary" href="#/plan/new">Manual action</a></div>';
      return;
    }

    var html = '<p class="muted" style="margin-top:0;">The app found ' + suggestions.length
      + ' candidate action' + (suggestions.length === 1 ? '' : 's') + ' in your feedback. Uncheck any to discard, edit titles or dates, then add them to the plan.</p>';
    html += '<form data-suggest-form="' + esc(meeting.id) + '">';

    suggestions.forEach(function (s, i) {
      html += '<div class="card sug-card">'
        + '<label class="sug-check"><input type="checkbox" name="acc' + i + '" checked> <span>Use this action</span></label>'
        + field('Action', '<input type="text" name="title' + i + '" value="' + esc(s.title) + '" required>')
        + field('Due date', '<input type="date" name="due' + i + '" value="' + esc(s.dueDate) + '">')
        + field('Success check', '<input type="text" name="check' + i + '" value="' + esc(s.successCheck) + '">')
        + '</div>';
    });

    html += '<input type="hidden" name="count" value="' + suggestions.length + '">'
      + '<div class="btn-row"><button class="btn btn-primary" type="submit">Add selected to plan</button>'
      + '<a class="btn btn-ghost" href="#/meetings">Skip</a></div></form>';
    viewEl.innerHTML = html;
  }

  // ============================================================
  // VIEW: Improvement plan
  // ============================================================
  function renderPlan(id) {
    if (id === 'new') return actionForm(null);
    if (id) {
      var a = findAction(id);
      if (a) return actionForm(a);
    }
    var html = '<a class="btn btn-primary" href="#/plan/new" style="margin-bottom:14px;display:flex;">+ New action</a>';
    var oa = openActions();
    html += '<p class="section-title">Open (' + oa.length + ')</p>';
    if (!oa.length) {
      html += '<div class="empty"><span class="big">&#127919;</span>Nothing open. Turn feedback into an action with a due date and success check.</div>';
    } else {
      var sorted = oa.slice().sort(function (a, b) {
        if (!a.dueDate) return 1; if (!b.dueDate) return -1;
        return a.dueDate < b.dueDate ? -1 : 1;
      });
      html += sorted.map(actionCard).join('');
    }
    var da = doneActions();
    if (da.length) {
      html += '<p class="section-title">Completed (' + da.length + ')</p>';
      html += da.map(actionCard).join('');
    }
    viewEl.innerHTML = html;
  }

  function actionCard(a) {
    var info = a.status === 'done' ? null : dueInfo(a);
    var m = a.meetingId ? findMeeting(a.meetingId) : null;
    var ci = checkinsFor(a.id);
    var html = '<div class="card action-card ' + (a.status === 'done' ? 'done' : '') + '">'
      + '<div class="meta-row">'
      + (a.dueDate ? '<span class="pill">' + esc(fmtDate(a.dueDate)) + '</span>' : '<span class="pill">No due date</span>')
      + (m ? '<span class="pill">' + esc(m.course || 'Course') + '</span>' : '')
      + '</div>'
      + '<h3 class="action-title">' + esc(a.title) + '</h3>'
      + '<div class="badge-row">'
      + (a.status === 'done'
        ? '<span class="badge done">Done' + (a.doneAt ? ' · ' + esc(fmtDate(a.doneAt)) : '') + '</span>'
        : '<span class="badge ' + info.cls + '">' + esc(info.label) + '</span>')
      + '</div>'
      + (a.successCheck ? '<p class="muted"><b style="color:var(--ink)">Success check:</b> ' + esc(a.successCheck) + '</p>' : '')
      + (m ? '<p class="muted">From meeting with ' + esc(m.lecturer || 'lecturer') + ' · ' + esc(fmtDate(m.date)) + '</p>' : '');

    // Check-in history (append-only timeline)
    if (ci.length) {
      html += '<ul class="timeline">' + ci.map(function (c) {
        return '<li><div class="when">' + esc(fmtDate(c.date)) + '</div><div class="what">' + esc(c.note) + '</div></li>';
      }).join('') + '</ul>';
    }

    // Inline check-in form
    html += '<form class="checkin-form" data-checkin="' + esc(a.id) + '" style="margin-top:10px;">'
      + '<div style="display:flex;gap:8px;">'
      + '<input type="date" name="date" value="' + todayStr() + '" style="max-width:150px;flex:0 0 140px;" required>'
      + '<input type="text" name="note" placeholder="Progress note..." required>'
      + '</div>'
      + '<button class="btn btn-ghost btn-sm" type="submit" style="margin-top:8px;">+ Add check-in</button>'
      + '</form>';

    html += '<div class="btn-row" style="margin-top:10px;">'
      + (a.status === 'done'
        ? '<button class="btn btn-ghost btn-sm" data-reopen="' + esc(a.id) + '">Reopen</button>'
        : '<button class="btn btn-primary btn-sm" data-done="' + esc(a.id) + '">Mark done</button>')
      + '<a class="btn btn-ghost btn-sm" href="#/plan/' + encodeURIComponent(a.id) + '">Edit</a>'
      + '<button class="btn btn-danger btn-sm" data-delete-action="' + esc(a.id) + '">Delete</button>'
      + '</div></div>';
    return html;
  }

  function actionForm(a) {
    var isEdit = !!a;
    var meetingOptions = '<option value="">Not linked to a meeting</option>'
      + state.meetings.slice().sort(function (x, y) { return x.date < y.date ? 1 : -1; }).map(function (m) {
        var sel = isEdit && a.meetingId === m.id ? ' selected' : '';
        return '<option value="' + esc(m.id) + '"' + sel + '>' + esc(fmtDate(m.date)) + ' — ' + esc(m.course || 'course') + '</option>';
      }).join('');

    viewEl.innerHTML =
      '<form class="card" data-action-form="' + (isEdit ? esc(a.id) : 'new') + '">'
      + '<h2>' + (isEdit ? 'Edit action' : 'New action') + '</h2>'
      + field('Action', '<input type="text" name="title" placeholder="e.g. Rewrite the methodology section" value="' + esc(isEdit ? a.title : '') + '" required>')
      + field('Due date', '<input type="date" name="dueDate" value="' + esc(isEdit ? a.dueDate : '') + '">')
      + field('How will I know it worked? (success check)', '<input type="text" name="successCheck" placeholder="e.g. Lecturer approves the revised section" value="' + esc(isEdit ? a.successCheck : '') + '">')
      + field('Linked meeting', '<select name="meetingId">' + meetingOptions + '</select>')
      + '<div class="btn-row"><button class="btn btn-primary" type="submit">' + (isEdit ? 'Save changes' : 'Add action') + '</button>'
      + '<a class="btn btn-ghost" href="#/plan">Cancel</a></div>'
      + '</form>';
  }

  // ============================================================
  // VIEW: Check-ins (all history, newest first)
  // ============================================================
  function renderCheckins() {
    if (!state.checkins.length) {
      viewEl.innerHTML = '<div class="empty"><span class="big">&#8635;</span>No check-ins yet. Add weekly progress notes from the Plan tab; old entries are never overwritten.</div>';
      return;
    }
    var all = state.checkins.slice().sort(function (a, b) {
      return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.createdAt < b.createdAt ? 1 : -1);
    });
    var html = '<ul class="timeline" style="border:none;margin:0;">' + all.map(function (c) {
      var a = findAction(c.actionId);
      return '<li><div class="when">' + esc(fmtDate(c.date)) + ' · ' + esc(a ? a.title : 'Deleted action') + '</div>'
        + '<div class="what">' + esc(c.note) + '</div></li>';
    }).join('') + '</ul>';
    viewEl.innerHTML = html;
  }

  // ============================================================
  // VIEW: Settings / backup
  // ============================================================
  function renderSettings() {
    viewEl.innerHTML =
      '<div class="card"><h2>Backup &amp; restore</h2>'
      + '<p class="muted">Notes are stored only in this browser on this device. They are not sent to any server and do not sync to other devices.</p>'
      + '<div class="btn-row" style="margin-top:10px;">'
      + '<button class="btn btn-primary" id="export-btn">Export backup</button>'
      + '<button class="btn btn-ghost" id="import-btn">Import backup</button>'
      + '</div>'
      + '<input type="file" id="import-file" accept="application/json,.json" class="visually-hidden">'
      + '</div>'
      + '<div class="card"><h2>How storage works</h2>'
      + '<p class="muted">Clearing browser data, using private mode, or moving to another device can remove your notes. Export a backup first and keep the file somewhere safe (e.g. Files, iCloud Drive, or email it to yourself). Import it on the same or another device to restore.</p>'
      + '<p class="muted">Adding automatic sync between devices would require a secure account and cloud storage — treat that as a separate project.</p>'
      + '</div>'
      + '<div class="card"><h2>About</h2><p class="muted">Study Loop · offline-capable web app · data version 1</p></div>';
  }

  function exportBackup() {
    var payload = {
      app: 'study-loop',
      exportedAt: new Date().toISOString(),
      data: state
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'study-loop-backup-' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Backup exported');
  }

  function importBackup(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(reader.result);
        // Accept both the wrapped export format and a raw state object
        var data = parsed.data && parsed.data.meetings ? parsed.data : parsed;
        if (!Array.isArray(data.meetings) || !Array.isArray(data.actions)) {
          throw new Error('unrecognized file');
        }
        state = {
          meetings: data.meetings,
          actions: data.actions,
          checkins: data.checkins || [],
          version: data.version || 1
        };
        saveState();
        render();
        toast('Backup imported');
      } catch (err) {
        toast('Import failed: not a Study Loop backup');
      }
    };
    reader.readAsText(file);
  }

  // ============================================================
  // Global event delegation
  // ============================================================
  document.addEventListener('click', function (e) {
    var t = e.target;

    if (t.id === 'export-btn') return exportBackup();
    if (t.id === 'import-btn') {
      e.preventDefault();
      document.getElementById('import-file').click();
      return;
    }

    var doneId = t.getAttribute && t.getAttribute('data-done');
    if (doneId) {
      var a1 = findAction(doneId);
      if (a1) { a1.status = 'done'; a1.doneAt = todayStr(); saveState(); render(); toast('Action marked done'); }
      return;
    }
    var reopenId = t.getAttribute && t.getAttribute('data-reopen');
    if (reopenId) {
      var a2 = findAction(reopenId);
      if (a2) { a2.status = 'open'; a2.doneAt = null; saveState(); render(); toast('Action reopened'); }
      return;
    }
    var delAction = t.getAttribute && t.getAttribute('data-delete-action');
    if (delAction) {
      if (window.confirm('Delete this action and its check-ins?')) {
        state.actions = state.actions.filter(function (x) { return x.id !== delAction; });
        state.checkins = state.checkins.filter(function (x) { return x.actionId !== delAction; });
        saveState(); render(); toast('Action deleted');
      }
      return;
    }
    var delMeeting = t.getAttribute && t.getAttribute('data-delete-meeting');
    if (delMeeting) {
      if (window.confirm('Delete this meeting note? Linked actions are kept.')) {
        state.meetings = state.meetings.filter(function (x) { return x.id !== delMeeting; });
        state.actions.forEach(function (x) { if (x.meetingId === delMeeting) x.meetingId = null; });
        saveState(); render(); toast('Meeting deleted');
      }
    }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;

    if (form.hasAttribute('data-meeting-form')) {
      e.preventDefault();
      var mv = formValues(form);
      var editId = form.getAttribute('data-meeting-form');
      var targetId;
      if (editId === 'new') {
        targetId = uid('mtg');
        state.meetings.push({
          id: targetId, date: mv.date, course: mv.course.trim(),
          lecturer: mv.lecturer.trim(), feedback: mv.feedback, question: mv.question,
          nextMeetingDate: mv.nextMeetingDate || null,
          createdAt: new Date().toISOString()
        });
        toast('Meeting saved');
      } else {
        var m = findMeeting(editId);
        if (m) {
          m.date = mv.date; m.course = mv.course.trim(); m.lecturer = mv.lecturer.trim();
          m.feedback = mv.feedback; m.question = mv.question;
          m.nextMeetingDate = mv.nextMeetingDate || null;
          m.updatedAt = new Date().toISOString();
        }
        targetId = editId;
        toast('Changes saved');
      }
      saveState();
      // Auto-plan: go straight to the review screen for accepted candidates.
      var candidates = buildSuggestions(findMeeting(targetId));
      navigate(candidates.length ? 'suggest/' + targetId : 'meetings');
      return;
    }

    if (form.hasAttribute('data-suggest-form')) {
      e.preventDefault();
      var sv = formValues(form);
      var meetingId = form.getAttribute('data-suggest-form');
      var total = Number(sv.count || 0);
      var added = 0;
      for (var ix = 0; ix < total; ix++) {
        if (!sv['acc' + ix]) continue;                       // discarded
        var title = (sv['title' + ix] || '').trim();
        if (!title) continue;
        state.actions.push({
          id: uid('act'), title: title,
          dueDate: sv['due' + ix] || null,
          successCheck: (sv['check' + ix] || '').trim(),
          meetingId: meetingId, status: 'open',
          createdAt: new Date().toISOString(), doneAt: null
        });
        added++;
      }
      saveState();
      toast(added ? added + ' action' + (added === 1 ? '' : 's') + ' added to plan' : 'No actions added');
      navigate('plan');
      return;
    }

    if (form.hasAttribute('data-action-form')) {
      e.preventDefault();
      var av = formValues(form);
      var aEditId = form.getAttribute('data-action-form');
      if (aEditId === 'new') {
        state.actions.push({
          id: uid('act'), title: av.title.trim(), dueDate: av.dueDate || null,
          successCheck: av.successCheck.trim(), meetingId: av.meetingId || null,
          status: 'open', createdAt: new Date().toISOString(), doneAt: null
        });
        toast('Action added');
      } else {
        var a = findAction(aEditId);
        if (a) {
          a.title = av.title.trim(); a.dueDate = av.dueDate || null;
          a.successCheck = av.successCheck.trim(); a.meetingId = av.meetingId || null;
        }
        toast('Changes saved');
      }
      saveState(); navigate('plan');
      return;
    }

    if (form.hasAttribute('data-checkin')) {
      e.preventDefault();
      var cv = formValues(form);
      state.checkins.push({
        id: uid('chk'), actionId: form.getAttribute('data-checkin'),
        date: cv.date, note: cv.note.trim(), createdAt: new Date().toISOString()
      });
      saveState(); render(); toast('Check-in added');
    }
  });

  function formValues(form) {
    var out = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') {
        out[el.name] = el.checked;          // boolean, not the static "on" value
      } else if (el.type === 'radio') {
        if (el.checked) out[el.name] = el.value;
      } else {
        out[el.name] = el.value;
      }
    });
    return out;
  }

  document.addEventListener('change', function (e) {
    if (e.target.id === 'import-file' && e.target.files.length) {
      importBackup(e.target.files[0]);
      e.target.value = '';
    }
  });

  // ============================================================
  // Service worker (offline support)
  // ============================================================
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (err) {
        console.warn('Service worker registration failed:', err);
      });
    });
  }

  // ---------- First paint ----------
  if (!location.hash) location.hash = '#/dashboard';
  render();
})();
