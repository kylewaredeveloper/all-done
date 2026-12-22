const STORAGE_KEY = "todos.v2";
  const LEGACY_KEY = "todos.v1";
  const QUOTE_KEY = "quoteIndex";
  const NOTIFIED_KEY = "notified.v1";
  const REMINDERS_KEY = "reminders";
  const DATA_VERSION = 1;
  const REPEATS = ["none", "daily", "weekly", "monthly"];
  const QUOTES = [
    { text: "The only way to do great work is to love what you do.", author: "Steve Jobs" },
    { text: "It always seems impossible until it's done.", author: "Nelson Mandela" },
    { text: "Well done is better than well said.", author: "Benjamin Franklin" },
    { text: "Do what you can, with what you have, where you are.", author: "Theodore Roosevelt" },
    { text: "You miss 100% of the shots you don't take.", author: "Wayne Gretzky" },
    { text: "It does not matter how slowly you go as long as you do not stop.", author: "Confucius" },
    { text: "Start where you are. Use what you have. Do what you can.", author: "Arthur Ashe" },
    { text: "The best way to predict the future is to create it.", author: "Peter Drucker" },
    { text: "Fall seven times, stand up eight.", author: "Japanese proverb" },
    { text: "Don't watch the clock; do what it does. Keep going.", author: "Sam Levenson" },
    { text: "The journey of a thousand miles begins with one step.", author: "Lao Tzu" },
    { text: "Dream big and dare to fail.", author: "Norman Vaughan" },
    { text: "The only limit to our realization of tomorrow is our doubts of today.", author: "Franklin D. Roosevelt" },
    { text: "If you want to lift yourself up, lift up someone else.", author: "Booker T. Washington" },
    { text: "It's not whether you get knocked down, it's whether you get up.", author: "Vince Lombardi" },
    { text: "You don't have to be great to start, but you have to start to be great.", author: "Zig Ziglar" },
    { text: "The best time to plant a tree was 20 years ago. The second best time is now.", author: "Chinese proverb" },
    { text: "Small deeds done are better than great deeds planned.", author: "Peter Marshall" },
    { text: "There are no shortcuts to any place worth going.", author: "Beverly Sills" },
    { text: "The difference between ordinary and extraordinary is that little extra.", author: "Jimmy Johnson" },
  ];

  const form = document.getElementById("todo-form");
  const newTodo = document.getElementById("new-todo");
  const newDue = document.getElementById("new-due");
  const newTime = document.getElementById("new-time");
  const newCategory = document.getElementById("new-category");
  const newRepeat = document.getElementById("new-repeat");
  const list = document.getElementById("todo-list");
  const countEl = document.getElementById("count");
  const clearBtn = document.getElementById("clear-done");
  const filterBtns = [...document.querySelectorAll(".filter")];
  const categoryFilterEl = document.getElementById("category-filter");
  const categoryOptions = document.getElementById("category-options");
  const toastEl = document.getElementById("toast");
  const themeToggle = document.getElementById("theme-toggle");
  const quoteTextEl = document.getElementById("quote-text");
  const quoteAuthorEl = document.getElementById("quote-author");
  const newQuoteBtn = document.getElementById("new-quote");
  const storageWarning = document.getElementById("storage-warning");
  const dismissWarning = document.getElementById("dismiss-warning");
  const searchInput = document.getElementById("task-search");
  const bulkActions = document.getElementById("bulk-actions");
  const completeVisibleBtn = document.getElementById("complete-visible");
  const deleteVisibleBtn = document.getElementById("delete-visible");
  const settingsToggle = document.getElementById("settings-toggle");
  const settingsDialog = document.getElementById("settings-dialog");
  const settingsClose = document.getElementById("settings-close");
  const settingsDone = document.getElementById("settings-done");
  const exportBtn = document.getElementById("export-btn");
  const importBtn = document.getElementById("import-btn");
  const importFile = document.getElementById("import-file");
  const importDialog = document.getElementById("import-dialog");
  const importSummary = document.getElementById("import-summary");
  const importCancel = document.getElementById("import-cancel");
  const importMerge = document.getElementById("import-merge");
  const importReplace = document.getElementById("import-replace");
  const remindersToggle = document.getElementById("reminders-toggle");
  const reminderStatus = document.getElementById("reminder-status");
  const installBtn = document.getElementById("install-btn");
  const toastMessageEl = document.getElementById("toast-message");
  const toastActionEl = document.getElementById("toast-action");
  const a11yStatus = document.getElementById("a11y-status");
  const themeColorMeta = document.getElementById("theme-color");

  let loadCorrupted = false;
  let todos = load();
  let filter = "all";
  let categoryFilter = "";
  let searchQuery = "";
  let toastTimer = null;
  let toastAction = null;
  let editingId = null;
  let editingSubId = null;
  let dragState = null;
  let quoteIndex = -1;
  let reminderEnabled = false;
  let notified = {};
  let pendingImport = null;
  let installPrompt = null;
  const expanded = new Set();

  // ---------- Data ----------

  function uid() {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function normalize(t) {
    if (!t || typeof t.text !== "string") return null;
    const due = typeof t.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.due) ? t.due : null;
    const dueTime = due && typeof t.dueTime === "string" ? readTime(t.dueTime) : null;
    const repeat = REPEATS.includes(t.repeat) ? t.repeat : "none";
    let repeatDay = Number.isInteger(t.repeatDay) && t.repeatDay >= 1 && t.repeatDay <= 31 ? t.repeatDay : null;
    if (repeat === "monthly" && due && repeatDay === null) repeatDay = parseISO(due).getDate();
    if (repeat !== "monthly" || !due) repeatDay = null;

    return {
      id: typeof t.id === "string" ? t.id : uid(),
      text: t.text,
      done: t.done === true,
      createdAt: Number.isFinite(t.createdAt) ? t.createdAt : Date.now(),
      due,
      dueTime,
      category: typeof t.category === "string" ? t.category.trim() : "",
      repeat,
      repeatDay,
      spawnedId: typeof t.spawnedId === "string" ? t.spawnedId : null,
      subtasks: Array.isArray(t.subtasks)
        ? t.subtasks
            .filter((s) => s && typeof s.text === "string")
            .map((s) => ({
              id: typeof s.id === "string" ? s.id : uid(),
              text: s.text,
              done: s.done === true,
            }))
        : [],
    };
  }

  // Keep unfinished tasks above finished ones; within each group the array
  // order is the manual order the user arranges by dragging.
  function pendingFirst(items) {
    return [...items.filter((t) => !t.done), ...items.filter((t) => t.done)];
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return pendingFirst(parsed.map(normalize).filter(Boolean));
        }
      }
    } catch {
      // Keep unreadable data instead of silently overwriting it later.
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) localStorage.setItem("todos.corrupt." + Date.now(), raw);
      } catch { /* ignore backup failure */ }
      loadCorrupted = true;
    }

    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "null");
      if (Array.isArray(legacy)) {
        const migrated = pendingFirst(legacy.map(normalize).filter(Boolean));
        if (migrated.length) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          localStorage.removeItem(LEGACY_KEY);
        }
        return migrated;
      }
    } catch { /* start empty */ }

    return [];
  }

  function storageAvailable() {
    try {
      const key = "__alldone_probe__";
      localStorage.setItem(key, "1");
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
      storageWarning.hidden = true;
      return true;
    } catch (err) {
      console.error("All Done!: could not save tasks", err);
      storageWarning.hidden = false;
      return false;
    }
  }

  // ---------- Dates ----------

  function toISO(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function parseISO(s) {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function todayStr() {
    return toISO(new Date());
  }

  function shiftDays(iso, days) {
    const d = parseISO(iso);
    d.setDate(d.getDate() + days);
    return toISO(d);
  }

  function shiftMonths(iso, months, anchorDay) {
    const d = parseISO(iso);
    const day = anchorDay || d.getDate();
    const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, lastDay));
    return toISO(target);
  }

  // The next occurrence is the first one strictly after today. Missed
  // occurrences are intentionally skipped instead of generating a backlog.
  function nextDueFor(todo) {
    const today = todayStr();
    const base = todo.due || today;

    if (todo.repeat === "daily" || todo.repeat === "weekly") {
      const step = todo.repeat === "daily" ? 1 : 7;
      let next = shiftDays(base, step);
      if (next <= today) {
        const gap = Math.round((parseISO(today) - parseISO(next)) / 86400000);
        next = shiftDays(next, (Math.floor(gap / step) + 1) * step);
      }
      return next;
    }

    if (todo.repeat === "monthly") {
      const anchor = todo.repeatDay || parseISO(base).getDate();
      const todayDate = parseISO(today);
      const baseDate = parseISO(base);
      const months =
        (todayDate.getFullYear() - baseDate.getFullYear()) * 12 +
        (todayDate.getMonth() - baseDate.getMonth());
      let next = shiftMonths(base, Math.max(1, months), anchor);
      let guard = 0;
      while (next <= today && guard++ < 24) next = shiftMonths(next, 1, anchor);
      return next;
    }

    return base;
  }

  function dayDiff(due) {
    return Math.round((parseISO(due) - parseISO(todayStr())) / 86400000);
  }

  function shortDate(iso) {
    const d = parseISO(iso);
    const opts = { month: "short", day: "numeric" };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
    return d.toLocaleDateString(undefined, opts);
  }

  function formatTime(value) {
    const [h, m] = value.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  function readTime(value) {
    const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return match[1] + ":" + match[2];
  }

  function dueInfo(due, time, done) {
    if (time) {
      const [h, m] = time.split(":").map(Number);
      const at = parseISO(due);
      at.setHours(h, m, 0, 0);
      const ms = at.getTime() - Date.now();

      if (!done && ms <= 0) {
        const minutes = Math.floor(-ms / 60000);
        if (minutes < 1) return { text: "Overdue", cls: "overdue" };
        if (minutes < 60) return { text: minutes + "m overdue", cls: "overdue" };
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return { text: hours + "h overdue", cls: "overdue" };
        const days = Math.floor(hours / 24);
        return { text: days + (days === 1 ? " day overdue" : " days overdue"), cls: "overdue" };
      }

      if (due === todayStr()) return { text: "Due today, " + formatTime(time), cls: "today" };
      if (due === shiftDays(todayStr(), 1)) {
        return { text: "Due tomorrow, " + formatTime(time), cls: "" };
      }
      return { text: "Due " + shortDate(due) + ", " + formatTime(time), cls: "" };
    }

    const diff = dayDiff(due);
    if (diff === 0) return { text: "Due today", cls: "today" };
    if (diff === 1) return { text: "Due tomorrow", cls: "" };
    if (diff < 0 && !done) {
      const n = -diff;
      return { text: n === 1 ? "1 day overdue" : n + " days overdue", cls: "overdue" };
    }
    return { text: "Due " + shortDate(due), cls: "" };
  }

  // ---------- Categories ----------

  function categories() {
    const seen = new Map();
    for (const t of todos) {
      if (!t.category) continue;
      const key = t.category.toLowerCase();
      if (!seen.has(key)) seen.set(key, t.category);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }

  function hueFor(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
    return Math.floor(h / 15) * 15;
  }

  // ---------- Filtering ----------

  function matches(t) {
    if (filter === "active" && t.done) return false;
    if (filter === "done" && !t.done) return false;
    if (categoryFilter && t.category.toLowerCase() !== categoryFilter.toLowerCase()) return false;
    if (searchQuery) {
      const haystack = [t.text, t.category, ...t.subtasks.map((s) => s.text)]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchQuery)) return false;
    }
    return true;
  }

  // ---------- Rendering ----------

  function renderCategoryOptions(cats) {
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "All categories";

    categoryFilterEl.replaceChildren(all);
    categoryOptions.replaceChildren();

    for (const c of cats) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      categoryFilterEl.append(opt);

      const dataOpt = document.createElement("option");
      dataOpt.value = c;
      categoryOptions.append(dataOpt);
    }

    categoryFilterEl.value = categoryFilter;
  }

  function render() {
    const cats = categories();
    if (categoryFilter && !cats.includes(categoryFilter)) categoryFilter = "";
    if (editingId && !todos.some((t) => t.id === editingId)) editingId = null;
    if (editingSubId && !todos.some((t) => t.subtasks.some((s) => s.id === editingSubId))) {
      editingSubId = null;
    }
    renderCategoryOptions(cats);

    list.replaceChildren();
    const items = todos.filter(matches);

    if (items.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty";
      if (todos.length === 0) {
        empty.textContent = "Nothing here yet — add your first task above.";
      } else if (searchQuery) {
        empty.textContent = "No tasks match “" + searchInput.value.trim() + "”.";
      } else if (categoryFilter) {
        empty.textContent = "No tasks in " + categoryFilter + ".";
      } else if (filter === "active") {
        empty.textContent = "All caught up! 🎉";
      } else if (filter === "done") {
        empty.textContent = "No completed tasks yet.";
      } else {
        empty.textContent = "No tasks match this view.";
      }
      list.append(empty);
    } else {
      for (const t of items) list.append(renderItem(t));
    }

    bulkActions.hidden = items.length === 0;
    completeVisibleBtn.disabled = !items.some((t) => !t.done);
    deleteVisibleBtn.disabled = items.length === 0;

    const remaining = todos.filter((t) => !t.done).length;
    countEl.textContent = remaining + (remaining === 1 ? " task left" : " tasks left");
    clearBtn.hidden = !todos.some((t) => t.done);

    if (editingId) {
      const item = itemEl(editingId);
      const editor = item && item.querySelector(".edit-text");
      if (editor) {
        editor.focus();
        editor.setSelectionRange(editor.value.length, editor.value.length);
      }
    } else if (editingSubId) {
      const input = document.getElementById("sub-edit-" + editingSubId);
      if (input) {
        input.focus();
        input.select();
      }
    }
  }

  function renderItem(todo) {
    const li = document.createElement("li");
    li.dataset.id = todo.id;
    if (todo.done) li.classList.add("completed");

    if (editingId === todo.id) {
      li.classList.add("editing");
      li.append(renderEditor(todo));
      return li;
    }

    const row = document.createElement("div");
    row.className = "item-row";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = todo.done;
    cb.id = "todo-" + todo.id;
    cb.dataset.role = "todo-check";

    const body = document.createElement("div");
    body.className = "body";

    const title = document.createElement("label");
    title.className = "title";
    title.htmlFor = cb.id;
    title.textContent = todo.text;
    body.append(title);

    const meta = document.createElement("div");
    meta.className = "meta";

    if (todo.due) {
      const info = dueInfo(todo.due, todo.dueTime, todo.done);
      const badge = document.createElement("span");
      badge.className = "badge due" + (info.cls ? " " + info.cls : "");
      badge.textContent = info.text;
      badge.title = "Due " + shortDate(todo.due) + (todo.dueTime ? " at " + formatTime(todo.dueTime) : "");
      meta.append(badge);
    }

    if (todo.category) {
      const cat = document.createElement("span");
      cat.className = "cat";
      cat.dataset.hue = String(hueFor(todo.category));
      cat.textContent = todo.category;
      meta.append(cat);
    }

    if (todo.repeat !== "none") {
      const rep = document.createElement("span");
      rep.className = "badge repeat";
      rep.textContent = "↻ " + todo.repeat[0].toUpperCase() + todo.repeat.slice(1);
      rep.title = "Repeats " + todo.repeat;
      meta.append(rep);
    }

    if (todo.subtasks.length) {
      const doneN = todo.subtasks.filter((s) => s.done).length;
      const prog = document.createElement("span");
      prog.className = "badge progress";
      if (doneN === todo.subtasks.length) prog.classList.add("all-done");
      prog.textContent = doneN + "/" + todo.subtasks.length + " subtasks";
      meta.append(prog);
    }

    if (meta.childNodes.length) body.append(meta);

    const actions = document.createElement("div");
    actions.className = "actions";

    if (!todo.done) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "icon-btn drag-handle";
      handle.id = "drag-" + todo.id;
      handle.dataset.action = "drag";
      handle.textContent = "⠿";
      handle.title = "Drag to reorder, or use the arrow keys";
      handle.setAttribute("aria-label", "Reorder " + todo.text);
      handle.setAttribute("aria-describedby", "reorder-help");
      handle.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown");
      actions.append(handle);
    }

    const isOpen = expanded.has(todo.id);
    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "icon-btn expand";
    expand.dataset.action = "expand";
    expand.textContent = "▸";
    expand.setAttribute("aria-expanded", String(isOpen));
    expand.title = isOpen ? "Hide sub-items" : "Show sub-items";
    expand.setAttribute("aria-label", (isOpen ? "Hide" : "Show") + " sub-items for " + todo.text);

    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "icon-btn edit";
    edit.dataset.action = "edit";
    edit.textContent = "✎";
    edit.title = "Edit task";
    edit.setAttribute("aria-label", "Edit " + todo.text);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "icon-btn delete";
    del.dataset.action = "delete";
    del.textContent = "×";
    del.title = "Delete task";
    del.setAttribute("aria-label", "Delete " + todo.text);

    actions.append(expand, edit, del);
    row.append(cb, body, actions);
    li.append(row);

    if (isOpen) li.append(renderSubs(todo));
    return li;
  }

  function renderEditor(todo) {
    const form = document.createElement("form");
    form.className = "edit-form";
    form.autocomplete = "off";
    form.dataset.action = "edit-form";

    const text = document.createElement("input");
    text.type = "text";
    text.className = "edit-text";
    text.value = todo.text;
    text.maxLength = 200;
    text.setAttribute("aria-label", "Task name");

    const fields = document.createElement("div");
    fields.className = "edit-fields";

    const dueField = document.createElement("label");
    dueField.className = "field";
    const dueLabel = document.createElement("span");
    dueLabel.textContent = "Due";
    const dueInput = document.createElement("input");
    dueInput.type = "date";
    dueInput.className = "edit-due";
    dueInput.value = todo.due || "";
    dueInput.setAttribute("aria-label", "Due date");
    dueField.append(dueLabel, dueInput);

    const timeField = document.createElement("label");
    timeField.className = "field";
    const timeLabel = document.createElement("span");
    timeLabel.textContent = "Time";
    const timeInput = document.createElement("input");
    timeInput.type = "time";
    timeInput.className = "edit-time";
    timeInput.step = "60";
    timeInput.value = todo.dueTime || "";
    timeInput.setAttribute("aria-label", "Due time");
    timeField.append(timeLabel, timeInput);

    const catField = document.createElement("label");
    catField.className = "field";
    const catLabel = document.createElement("span");
    catLabel.textContent = "Category";
    const catInput = document.createElement("input");
    catInput.type = "text";
    catInput.className = "edit-category";
    catInput.value = todo.category;
    catInput.maxLength = 24;
    catInput.setAttribute("list", "category-options");
    catInput.setAttribute("aria-label", "Category");
    catField.append(catLabel, catInput);

    const repField = document.createElement("label");
    repField.className = "field";
    const repLabel = document.createElement("span");
    repLabel.textContent = "Repeat";
    const repSelect = document.createElement("select");
    repSelect.className = "edit-repeat";
    repSelect.setAttribute("aria-label", "Repeat");
    for (const [value, label] of [
      ["none", "Doesn't repeat"],
      ["daily", "Daily"],
      ["weekly", "Weekly"],
      ["monthly", "Monthly"],
    ]) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = label;
      repSelect.append(opt);
    }
    repSelect.value = todo.repeat;
    repField.append(repLabel, repSelect);

    fields.append(dueField, timeField, catField, repField);

    const actions = document.createElement("div");
    actions.className = "edit-actions";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn-ghost";
    cancel.dataset.action = "cancel-edit";
    cancel.textContent = "Cancel";

    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "btn-save";
    saveBtn.textContent = "Save";

    actions.append(cancel, saveBtn);
    form.append(text, fields, actions);

    return form;
  }

  function renderSubs(todo) {
    const wrap = document.createElement("div");
    wrap.className = "subs";

    const ul = document.createElement("ul");
    ul.className = "sub-list";

    for (const sub of todo.subtasks) {
      const li = document.createElement("li");
      li.dataset.subId = sub.id;

      if (editingSubId === sub.id) {
        li.className = "sub-item editing";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "sub-edit-input";
        input.id = "sub-edit-" + sub.id;
        input.dataset.role = "sub-edit-input";
        input.dataset.subId = sub.id;
        input.value = sub.text;
        input.maxLength = 200;
        input.setAttribute("aria-label", "Edit sub-item " + sub.text);

        li.append(input);
        ul.append(li);
        continue;
      }

      li.className = "sub-item" + (sub.done ? " done" : "");

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = sub.done;
      cb.id = "sub-" + sub.id;
      cb.dataset.role = "sub-check";

      const label = document.createElement("label");
      label.htmlFor = cb.id;
      label.textContent = sub.text;

      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "icon-btn sub-edit";
      edit.dataset.action = "sub-edit";
      edit.textContent = "✎";
      edit.title = "Edit sub-item";
      edit.setAttribute("aria-label", "Edit sub-item " + sub.text);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "icon-btn delete";
      del.dataset.action = "sub-delete";
      del.textContent = "×";
      del.title = "Delete sub-item";
      del.setAttribute("aria-label", "Delete sub-item " + sub.text);

      li.append(cb, label, edit, del);
      ul.append(li);
    }

    const subForm = document.createElement("form");
    subForm.className = "sub-add";
    subForm.autocomplete = "off";
    subForm.dataset.action = "sub-form";

    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Add a sub-item";
    input.maxLength = 200;
    input.setAttribute("aria-label", "Add sub-item to " + todo.text);

    const add = document.createElement("button");
    add.type = "submit";
    add.textContent = "Add";

    subForm.append(input, add);

    wrap.append(ul, subForm);
    return wrap;
  }

  function itemEl(id) {
    return [...list.children].find((n) => n.dataset.id === id) || null;
  }

  function focusSubInput(id) {
    const item = itemEl(id);
    const input = item && item.querySelector(".sub-add input");
    if (input) input.focus();
  }

  // ---------- Row interaction (event delegation) ----------

  function closestFromEvent(e, selector) {
    const target = e.target instanceof Element ? e.target : null;
    return target ? target.closest(selector) : null;
  }

  function todoFromEvent(e) {
    const li = closestFromEvent(e, "#todo-list > li");
    if (!li || !li.dataset.id) return null;
    const todo = todos.find((t) => t.id === li.dataset.id);
    return todo ? { li, todo } : null;
  }

  function subFromEvent(e) {
    const ctx = todoFromEvent(e);
    if (!ctx) return null;
    const subLi = closestFromEvent(e, ".sub-item[data-sub-id]");
    if (!subLi) return null;
    const sub = ctx.todo.subtasks.find((s) => s.id === subLi.dataset.subId);
    return sub ? { ...ctx, sub, subLi } : null;
  }

  function onListClick(e) {
    const actionEl = closestFromEvent(e, "[data-action]");
    if (!actionEl) return;
    const ctx = todoFromEvent(e);
    if (!ctx) return;
    const { todo } = ctx;

    switch (actionEl.dataset.action) {
      case "expand":
        if (expanded.has(todo.id)) expanded.delete(todo.id);
        else expanded.add(todo.id);
        render();
        break;
      case "edit":
        editingId = todo.id;
        editingSubId = null;
        render();
        break;
      case "delete":
        deleteTodo(todo);
        break;
      case "cancel-edit":
        editingId = null;
        render();
        break;
      case "sub-edit": {
        const s = subFromEvent(e);
        if (!s) return;
        editingSubId = s.sub.id;
        render();
        break;
      }
      case "sub-delete": {
        const s = subFromEvent(e);
        if (!s) return;
        todo.subtasks = todo.subtasks.filter((x) => x.id !== s.sub.id);
        if (editingSubId === s.sub.id) editingSubId = null;
        save();
        render();
        break;
      }
    }
  }

  function onListChange(e) {
    const cb = e.target;
    if (!(cb instanceof HTMLInputElement) || cb.type !== "checkbox") return;

    const ctx = todoFromEvent(e);
    if (!ctx) return;
    const focused = document.activeElement === cb;

    if (cb.dataset.role === "sub-check") {
      const s = subFromEvent(e);
      if (!s) return;
      s.sub.done = cb.checked;
      save();
      render();
    } else if (cb.dataset.role === "todo-check") {
      setDone(ctx.todo, cb.checked);
    } else {
      return;
    }

    if (focused) {
      const next = document.getElementById(cb.id);
      if (next) next.focus();
    }
  }

  function onListSubmit(e) {
    const form = closestFromEvent(e, "form[data-action]");
    if (!form) return;
    const ctx = todoFromEvent(e);
    if (!ctx) return;
    e.preventDefault();

    if (form.dataset.action === "edit-form") saveEdit(ctx.todo, form);
    else if (form.dataset.action === "sub-form") addSub(ctx.todo, form);
  }

  function onListKeyDown(e) {
    const subInput = closestFromEvent(e, 'input[data-role="sub-edit-input"]');
    if (subInput) {
      if (e.key === "Enter") {
        e.preventDefault();
        commitSubEdit(subInput, true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        commitSubEdit(subInput, false);
      }
      return;
    }

    const handle = closestFromEvent(e, '[data-action="drag"]');
    if (handle && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const ctx = todoFromEvent(e);
      if (ctx) moveVisible(ctx.todo, e.key === "ArrowUp" ? -1 : 1);
      return;
    }

    if (e.key === "Escape" && closestFromEvent(e, 'form[data-action="edit-form"]')) {
      e.preventDefault();
      editingId = null;
      render();
    }
  }

  function onListFocusOut(e) {
    const input = closestFromEvent(e, 'input[data-role="sub-edit-input"]');
    if (input) commitSubEdit(input, true);
  }

  function onListPointerDown(e) {
    const handle = closestFromEvent(e, '[data-action="drag"]');
    if (!handle) return;
    const ctx = todoFromEvent(e);
    if (ctx) beginDrag(e, ctx.todo);
  }

  function deleteTodo(todo) {
    const index = todos.indexOf(todo);
    if (index === -1) return;

    todos.splice(index, 1);
    expanded.delete(todo.id);
    if (editingId === todo.id) editingId = null;
    if (editingSubId && todo.subtasks.some((s) => s.id === editingSubId)) editingSubId = null;
    cleanupNotified(todo.id);
    save();
    render();

    showToast("Deleted “" + truncate(todo.text, 40) + "”.", "Undo", () => {
      todos.splice(Math.min(index, todos.length), 0, todo);
      save();
      render();
    }, 6000);
  }

  function saveEdit(todo, form) {
    const textInput = form.querySelector(".edit-text");
    const value = textInput.value.trim();
    if (!value) {
      textInput.focus();
      return;
    }

    const dueInput = form.querySelector(".edit-due");
    const timeInput = form.querySelector(".edit-time");
    const catInput = form.querySelector(".edit-category");
    const repSelect = form.querySelector(".edit-repeat");

    const time = readTime(timeInput.value);
    let due = /^\d{4}-\d{2}-\d{2}$/.test(dueInput.value) ? dueInput.value : null;
    const repeat = REPEATS.includes(repSelect.value) ? repSelect.value : "none";
    if (!due && (time || repeat !== "none")) due = todayStr();
    const preserveDay = repeat === "monthly" && todo.repeat === "monthly" && todo.due === due
      ? todo.repeatDay
      : null;

    todo.text = value;
    todo.due = due;
    todo.dueTime = due ? time : null;
    todo.category = catInput.value.trim();
    todo.repeat = repeat;
    todo.repeatDay = repeat === "monthly" && due
      ? (preserveDay || parseISO(due).getDate())
      : null;
    editingId = null;
    save();
    render();
  }

  function addSub(todo, form) {
    const input = form.querySelector("input");
    const text = input.value.trim();
    if (!text) return;

    todo.subtasks.push({ id: uid(), text, done: false });
    expanded.add(todo.id);
    save();
    render();
    focusSubInput(todo.id);
  }

  function commitSubEdit(input, commit) {
    const subId = input.dataset.subId;
    if (editingSubId !== subId) return;

    const todo = todos.find((t) => t.subtasks.some((s) => s.id === subId));
    if (!todo) {
      editingSubId = null;
      render();
      return;
    }

    if (commit) {
      const value = input.value.trim();
      if (value) {
        const sub = todo.subtasks.find((s) => s.id === subId);
        if (sub) sub.text = value;
      }
    }
    editingSubId = null;
    save();
    render();
  }

  // ---------- Actions ----------

  function insertPending(todo) {
    const firstDone = todos.findIndex((t) => t.done);
    if (firstDone === -1) todos.push(todo);
    else todos.splice(firstDone, 0, todo);
  }

  function completeTodo(todo, quiet = false) {
    todo.done = true;
    for (const sub of todo.subtasks) sub.done = true;

    // Move it into the finished block before spawning, so insertPending()
    // still places the next occurrence at the end of the active list.
    const at = todos.indexOf(todo);
    if (at !== -1) {
      todos.splice(at, 1);
      todos.push(todo);
    }
    if (todo.repeat !== "none") spawnNext(todo, quiet);
  }

  function reopenTodo(todo) {
    if (todo.spawnedId) {
      // Undoing completion of a recurring task also removes the next
      // occurrence it created, as long as that occurrence is still pending.
      const idx = todos.findIndex((t) => t.id === todo.spawnedId && !t.done);
      if (idx !== -1) {
        todos.splice(idx, 1);
        showToast("Removed the next occurrence.");
      }
      todo.spawnedId = null;
    }
    const at = todos.indexOf(todo);
    if (at !== -1) todos.splice(at, 1);
    insertPending(todo);
  }

  function setDone(todo, value) {
    if (value) completeTodo(todo);
    else reopenTodo(todo);
    save();
    render();
  }

  function spawnNext(todo, quiet = false) {
    const nextDue = nextDueFor(todo);
    const next = {
      id: uid(),
      text: todo.text,
      done: false,
      createdAt: Date.now(),
      due: nextDue,
      dueTime: todo.dueTime,
      category: todo.category,
      repeat: todo.repeat,
      repeatDay: todo.repeatDay,
      spawnedId: null,
      subtasks: todo.subtasks.map((s) => ({ id: uid(), text: s.text, done: false })),
    };
    insertPending(next);
    todo.spawnedId = next.id;

    if (!quiet) {
      const when = shortDate(nextDue) + (todo.dueTime ? ", " + formatTime(todo.dueTime) : "");
      showToast("Repeats " + todo.repeat + " — next due " + when + ".");
    }
    return next;
  }

  // ---------- Dragging ----------

  function beginDrag(e, todo) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    dragState = {
      id: todo.id,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      targetId: null,
      after: false,
    };
    window.addEventListener("pointermove", onDragMove, { passive: false });
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragEnd);
  }

  function onDragMove(e) {
    if (!dragState) return;

    if (!dragState.active) {
      if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) < 5) return;
      dragState.active = true;
      const item = itemEl(dragState.id);
      if (item) item.classList.add("dragging");
      document.body.classList.add("is-dragging");
    }

    e.preventDefault();

    for (const n of list.children) n.classList.remove("drop-before", "drop-after");
    dragState.targetId = null;

    const el = document.elementFromPoint(e.clientX, e.clientY);
    const li = el && el.closest ? el.closest("#todo-list > li") : null;
    if (!li || li.dataset.id === dragState.id) return;

    const target = todos.find((t) => t.id === li.dataset.id);
    if (!target || target.done) return;

    const rect = li.getBoundingClientRect();
    dragState.after = e.clientY > rect.top + rect.height / 2;
    li.classList.add(dragState.after ? "drop-after" : "drop-before");
    dragState.targetId = target.id;
  }

  function onDragEnd() {
    const state = dragState;
    dragState = null;
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
    document.body.classList.remove("is-dragging");
    for (const n of list.children) n.classList.remove("dragging", "drop-before", "drop-after");

    if (state && state.active && state.targetId) {
      reorderTodo(state.id, state.targetId, state.after);
    }
  }

  function reorderTodo(dragId, targetId, after) {
    const from = todos.findIndex((t) => t.id === dragId);
    const dragged = todos[from];
    if (!dragged || dragged.done) return;

    todos.splice(from, 1);
    let to = todos.findIndex((t) => t.id === targetId);
    if (to === -1) {
      todos.splice(from, 0, dragged);
      return;
    }
    if (after) to += 1;
    todos.splice(to, 0, dragged);
    save();
    render();

    const visible = todos.filter((t) => !t.done && matches(t));
    const position = visible.findIndex((t) => t.id === dragged.id) + 1;
    announce("Moved " + dragged.text + " to position " + position + " of " + visible.length + ".");
  }

  function moveVisible(todo, direction) {
    const visible = todos.filter((t) => !t.done && matches(t));
    const i = visible.findIndex((t) => t.id === todo.id);
    const j = i + direction;
    if (i === -1 || j < 0 || j >= visible.length) return;

    const a = todos.indexOf(todo);
    const b = todos.indexOf(visible[j]);
    if (a === -1 || b === -1) return;
    [todos[a], todos[b]] = [todos[b], todos[a]];
    save();
    render();

    const handle = document.getElementById("drag-" + todo.id);
    if (handle) handle.focus();
    announce("Moved " + todo.text + " to position " + (j + 1) + " of " + visible.length + ".");
  }

  function refreshDueBadges() {
    const byId = new Map(todos.map((t) => [t.id, t]));
    for (const li of list.children) {
      const todo = byId.get(li.dataset.id);
      if (!todo || !todo.due) continue;
      const badge = li.querySelector(".badge.due");
      if (!badge) continue;

      const info = dueInfo(todo.due, todo.dueTime, todo.done);
      badge.className = "badge due" + (info.cls ? " " + info.cls : "");
      badge.textContent = info.text;
      badge.title = "Due " + shortDate(todo.due) + (todo.dueTime ? " at " + formatTime(todo.dueTime) : "");
    }
  }

  function setFilter(next) {
    filter = next;
    editingId = null;
    editingSubId = null;
    for (const btn of filterBtns) {
      btn.setAttribute("aria-pressed", String(btn.dataset.filter === next));
    }
    render();
  }

  function truncate(text, max) {
    return text.length > max ? text.slice(0, max - 1) + "…" : text;
  }

  function announce(message) {
    a11yStatus.textContent = "";
    setTimeout(() => {
      a11yStatus.textContent = message;
    }, 30);
  }

  function hideToast() {
    toastEl.classList.remove("show");
    toastAction = null;
    toastActionEl.hidden = true;
  }

  function showToast(message, actionLabel, action, duration = 2800) {
    toastMessageEl.textContent = message;
    clearTimeout(toastTimer);

    if (actionLabel && action) {
      toastActionEl.hidden = false;
      toastActionEl.textContent = actionLabel;
      toastAction = action;
    } else {
      toastActionEl.hidden = true;
      toastAction = null;
    }

    toastEl.classList.add("show");
    toastTimer = setTimeout(hideToast, duration);
  }

  function cleanupNotified(id) {
    if (Object.prototype.hasOwnProperty.call(notified, id)) {
      delete notified[id];
      try {
        localStorage.setItem(NOTIFIED_KEY, JSON.stringify(notified));
      } catch { /* storage unavailable */ }
    }
  }

  // ---------- Backup and import ----------

  function exportTasks() {
    const payload = {
      app: "alldone",
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      todos,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "alldone-" + todayStr() + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Exported " + todos.length + (todos.length === 1 ? " task." : " tasks."));
  }

  function resetView() {
    filter = "all";
    categoryFilter = "";
    searchQuery = "";
    searchInput.value = "";
    for (const btn of filterBtns) {
      btn.setAttribute("aria-pressed", String(btn.dataset.filter === "all"));
    }
    render();
  }

  function applyImport(mode) {
    const imported = pendingImport;
    pendingImport = null;
    importDialog.close();
    if (!imported) return;

    if (mode === "replace") {
      todos = imported;
      expanded.clear();
      editingId = null;
      editingSubId = null;
      notified = {};
      try { localStorage.setItem(NOTIFIED_KEY, "{}"); } catch { /* ignore */ }
      save();
      resetView();
      showToast("Replaced the list with " + imported.length + (imported.length === 1 ? " task." : " tasks."));
      return;
    }

    const ids = new Set(todos.map((t) => t.id));
    const additions = imported.filter((t) => !ids.has(t.id));
    todos = pendingFirst([...todos, ...additions]);
    save();
    resetView();
    showToast("Merged " + additions.length + (additions.length === 1 ? " new task." : " new tasks."));
  }

  // ---------- Bulk actions ----------

  function completeAllVisible() {
    const targets = todos.filter((t) => !t.done && matches(t));
    if (targets.length === 0) return;

    for (const todo of targets) completeTodo(todo, true);
    save();
    render();
    showToast("Completed " + targets.length + (targets.length === 1 ? " visible task." : " visible tasks."));
  }

  function deleteAllVisible() {
    const targets = todos.filter(matches);
    if (targets.length === 0) return;

    const entries = targets
      .map((todo) => ({ todo, index: todos.indexOf(todo) }))
      .sort((a, b) => a.index - b.index);
    const ids = new Set(targets.map((t) => t.id));

    todos = todos.filter((t) => !ids.has(t.id));
    targets.forEach((t) => cleanupNotified(t.id));
    save();
    render();

    showToast(
      "Deleted " + targets.length + (targets.length === 1 ? " visible task." : " visible tasks."),
      "Undo",
      () => {
        for (const entry of entries) {
          todos.splice(Math.min(entry.index, todos.length), 0, entry.todo);
        }
        save();
        render();
      },
      6000
    );
  }

  // ---------- Reminders ----------

  function loadNotified() {
    try {
      const raw = localStorage.getItem(NOTIFIED_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch { /* ignore */ }
    return {};
  }

  function pruneNotified() {
    const ids = new Set(todos.map((t) => t.id));
    let changed = false;
    for (const id of Object.keys(notified)) {
      if (!ids.has(id)) {
        delete notified[id];
        changed = true;
      }
    }
    if (changed) {
      try { localStorage.setItem(NOTIFIED_KEY, JSON.stringify(notified)); } catch { /* ignore */ }
    }
  }

  function dueSignature(todo) {
    return todo.due + "T" + (todo.dueTime || "");
  }

  function checkReminders() {
    if (!reminderEnabled) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    const now = Date.now();
    let changed = false;

    for (const todo of todos) {
      if (todo.done || !todo.due || !todo.dueTime) continue;

      const [h, m] = todo.dueTime.split(":").map(Number);
      const at = parseISO(todo.due);
      at.setHours(h, m, 0, 0);
      const overdueMs = now - at.getTime();

      // Only alert for tasks that became due in the last day.
      if (overdueMs < 0 || overdueMs > 86400000) continue;

      const signature = dueSignature(todo);
      if (notified[todo.id] === signature) continue;

      try {
        const notification = new Notification("All Done! — task due", {
          body: todo.text + " · " + formatTime(todo.dueTime),
          tag: "todo-" + todo.id,
          icon: "icon-192.png",
        });
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
      } catch { /* ignore notification failures */ }

      notified[todo.id] = signature;
      changed = true;
    }

    if (changed) {
      try { localStorage.setItem(NOTIFIED_KEY, JSON.stringify(notified)); } catch { /* ignore */ }
    }
  }

  function updateReminderUI() {
    const supported = "Notification" in window;
    const granted = supported && Notification.permission === "granted";
    remindersToggle.checked = reminderEnabled && granted;

    if (!supported) {
      reminderStatus.textContent = "Notifications aren't supported in this browser.";
    } else if (Notification.permission === "denied") {
      reminderStatus.textContent = "Notifications are blocked in your browser settings.";
    } else if (reminderEnabled && granted) {
      reminderStatus.textContent = "Reminders are on while this page is open.";
    } else {
      reminderStatus.textContent = "Reminders are off.";
    }
  }

  function setReminderPreference(on) {
    reminderEnabled = on;
    try { localStorage.setItem(REMINDERS_KEY, on ? "on" : "off"); } catch { /* ignore */ }
    updateReminderUI();
  }

  async function enableReminders() {
    if (!("Notification" in window)) {
      setReminderPreference(false);
      return;
    }

    let permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch { /* ignore */ }
    }

    if (permission === "granted") {
      setReminderPreference(true);
      checkReminders();
    } else {
      setReminderPreference(false);
      showToast("Notifications are blocked. Allow them in your browser settings to use reminders.");
    }
  }

  // ---------- PWA ----------

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.warn("All Done!: service worker registration failed", err);
    });
  }

  // ---------- Quote ----------

  function showQuote(index) {
    quoteIndex = index;
    const quote = QUOTES[index];
    quoteTextEl.textContent = quote.text;
    quoteAuthorEl.textContent = quote.author ? "— " + quote.author : "";
    try {
      localStorage.setItem(QUOTE_KEY, String(index));
    } catch { /* storage unavailable */ }
  }

  function showRandomQuote() {
    let next = 0;
    if (QUOTES.length > 1) {
      do {
        next = Math.floor(Math.random() * QUOTES.length);
      } while (next === quoteIndex);
    }
    showQuote(next);
  }

  // Each page load continues where the last one stopped.
  function showLoadedQuote() {
    let last = NaN;
    try {
      const raw = localStorage.getItem(QUOTE_KEY);
      if (raw !== null) last = Number(raw);
    } catch { /* storage unavailable */ }

    if (!Number.isInteger(last) || last < 0 || last >= QUOTES.length) {
      showQuote(Math.floor(Math.random() * QUOTES.length));
    } else {
      showQuote((last + 1) % QUOTES.length);
    }
  }

  // ---------- Theme ----------

  function currentTheme() {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  }

  function updateThemeToggle() {
    const dark = currentTheme() === "dark";
    const label = dark ? "Switch to light mode" : "Switch to dark mode";
    themeToggle.setAttribute("aria-label", label);
    themeToggle.title = label;
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    if (themeColorMeta) themeColorMeta.content = theme === "dark" ? "#131519" : "#f4f5f7";
    updateThemeToggle();
  }

  function setTheme(theme) {
    applyTheme(theme);
    try {
      localStorage.setItem("theme", theme);
    } catch { /* storage unavailable */ }
  }

  // Follow the OS until the person makes a choice.
  const systemTheme = matchMedia("(prefers-color-scheme: dark)");
  systemTheme.addEventListener("change", (e) => {
    let saved = null;
    try { saved = localStorage.getItem("theme"); } catch { /* ignore */ }
    if (!saved) applyTheme(e.matches ? "dark" : "light");
  });

  applyTheme(currentTheme());

  // ---------- Events ----------

  // One set of listeners handles every row, including rows re-created later.
  list.addEventListener("click", onListClick);
  list.addEventListener("change", onListChange);
  list.addEventListener("submit", onListSubmit);
  list.addEventListener("keydown", onListKeyDown);
  list.addEventListener("focusout", onListFocusOut);
  list.addEventListener("pointerdown", onListPointerDown);

  themeToggle.addEventListener("click", () => {
    setTheme(currentTheme() === "dark" ? "light" : "dark");
  });

  newQuoteBtn.addEventListener("click", showRandomQuote);

  toastActionEl.addEventListener("click", () => {
    const action = toastAction;
    hideToast();
    if (action) action();
  });

  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || !toastAction) return;
    const el = e.target;
    if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) {
      return;
    }
    e.preventDefault();
    const action = toastAction;
    hideToast();
    action();
  });

  dismissWarning.addEventListener("click", () => {
    storageWarning.hidden = true;
  });

  completeVisibleBtn.addEventListener("click", completeAllVisible);
  deleteVisibleBtn.addEventListener("click", deleteAllVisible);

  settingsToggle.addEventListener("click", () => {
    updateReminderUI();
    settingsDialog.showModal();
  });

  settingsClose.addEventListener("click", () => settingsDialog.close());
  settingsDone.addEventListener("click", () => settingsDialog.close());
  settingsDialog.addEventListener("click", (e) => {
    if (e.target === settingsDialog) settingsDialog.close();
  });

  exportBtn.addEventListener("click", () => {
    settingsDialog.close();
    exportTasks();
  });

  importBtn.addEventListener("click", () => importFile.click());

  importFile.addEventListener("change", async () => {
    const file = importFile.files && importFile.files[0];
    importFile.value = "";
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      showToast("That file is too large to import (max 5 MB).");
      return;
    }

    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const raw = Array.isArray(data) ? data : data && Array.isArray(data.todos) ? data.todos : null;
      if (!raw) throw new Error("No tasks array");

      const imported = pendingFirst(raw.map(normalize).filter(Boolean));
      if (imported.length === 0) {
        showToast("No valid tasks found in that file.");
        return;
      }

      pendingImport = imported;
      importSummary.textContent =
        "Found " + imported.length + (imported.length === 1 ? " task." : " tasks.") +
        " Replace your current list, or merge the imported tasks into it?";
      settingsDialog.close();
      importDialog.showModal();
    } catch {
      showToast("Couldn't read that file. Choose an All Done! JSON export.");
    }
  });

  importCancel.addEventListener("click", () => {
    pendingImport = null;
    importDialog.close();
  });

  importMerge.addEventListener("click", () => applyImport("merge"));
  importReplace.addEventListener("click", () => applyImport("replace"));

  importDialog.addEventListener("click", (e) => {
    if (e.target === importDialog) {
      pendingImport = null;
      importDialog.close();
    }
  });

  remindersToggle.addEventListener("change", () => {
    if (remindersToggle.checked) enableReminders();
    else setReminderPreference(false);
  });

  installBtn.addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } catch { /* ignore */ }
    installPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
    installBtn.hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installBtn.hidden = true;
    showToast("All Done! was installed.");
  });

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) {
      todos = load();
      render();
      showToast("Updated from another tab.");
    } else if (e.key === "theme" && (e.newValue === "light" || e.newValue === "dark")) {
      applyTheme(e.newValue);
    } else if (e.key === REMINDERS_KEY) {
      reminderEnabled = e.newValue === "on";
      updateReminderUI();
    } else if (e.key === NOTIFIED_KEY) {
      notified = loadNotified();
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = newTodo.value.trim();
    if (!text) return;

    const repeat = REPEATS.includes(newRepeat.value) ? newRepeat.value : "none";
    const time = readTime(newTime.value);
    let due = /^\d{4}-\d{2}-\d{2}$/.test(newDue.value) ? newDue.value : null;
    if (!due && (time || repeat !== "none")) due = todayStr();

    insertPending({
      id: uid(),
      text,
      done: false,
      createdAt: Date.now(),
      due,
      dueTime: due ? time : null,
      category: newCategory.value.trim(),
      repeat,
      repeatDay: repeat === "monthly" && due ? parseISO(due).getDate() : null,
      spawnedId: null,
      subtasks: [],
    });

    newTodo.value = "";
    newDue.value = "";
    newTime.value = "";
    newRepeat.value = "none";
    save();

    if (filter === "done") setFilter("all");
    else render();
    announce("Added " + text + ".");
    newTodo.focus();
  });

  for (const btn of filterBtns) {
    btn.addEventListener("click", () => setFilter(btn.dataset.filter));
  }

  categoryFilterEl.addEventListener("change", () => {
    categoryFilter = categoryFilterEl.value;
    editingId = null;
    editingSubId = null;
    render();
  });

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value.trim().toLowerCase();
    render();
  });

  clearBtn.addEventListener("click", () => {
    const removed = todos.filter((t) => t.done);
    if (removed.length === 0) return;

    todos = todos.filter((t) => !t.done);
    removed.forEach((t) => cleanupNotified(t.id));
    save();
    render();

    const label = removed.length === 1 ? "1 completed task" : removed.length + " completed tasks";
    showToast("Cleared " + label + ".", "Undo", () => {
      todos.push(...removed);
      save();
      render();
    }, 6000);
  });

  notified = loadNotified();
  pruneNotified();

  try {
    reminderEnabled = localStorage.getItem(REMINDERS_KEY) === "on";
  } catch {
    reminderEnabled = false;
  }
  if (reminderEnabled && (!("Notification" in window) || Notification.permission !== "granted")) {
    reminderEnabled = false;
  }
  updateReminderUI();

  if (!storageAvailable()) storageWarning.hidden = false;

  render();
  showLoadedQuote();
  checkReminders();
  registerServiceWorker();

  if (loadCorrupted) {
    showToast("Some saved tasks couldn't be read. A backup was kept in this browser.", null, null, 8000);
  }

  setInterval(() => {
    refreshDueBadges();
    checkReminders();
  }, 60000);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      refreshDueBadges();
      checkReminders();
    }
  });
