import calendar
import datetime as dt
import json
import os
import tempfile
import threading
import unittest
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    "connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; "
    "form-action 'self'; frame-ancestors 'none'"
)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript",
        ".svg": "image/svg+xml",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Permissions-Policy", "geolocation=(), camera=(), microphone=()"
        )
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        super().end_headers()

    def log_message(self, *args):
        pass


class AppTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"

        cls.pw = sync_playwright().start()
        channel = os.environ.get("PLAYWRIGHT_CHANNEL")
        if not channel and os.name == "nt":
            channel = "msedge"
        cls.browser = cls.pw.chromium.launch(channel=channel or None, headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.console_errors = []
        self.context = self.make_context()
        self.page = self.context.new_page()
        self.page.on(
            "console",
            lambda msg: self.console_errors.append(msg.text) if msg.type == "error" else None,
        )
        self.page.on("pageerror", lambda exc: self.console_errors.append(str(exc)))
        self.page.goto(f"{self.base}/index.html", wait_until="load")
        self.page.wait_for_selector("#todo-form")

    def tearDown(self):
        errors = list(self.console_errors)
        self.context.close()
        unexpected = [e for e in errors if "could not save tasks" not in e]
        self.assertEqual(unexpected, [], f"Unexpected console errors: {unexpected}")

    def make_context(self, service_workers="block", init_script=None):
        context = self.browser.new_context(
            service_workers=service_workers,
            viewport={"width": 1280, "height": 900},
        )
        if init_script:
            context.add_init_script(init_script)
        return context

    # ---------- helpers ----------

    def tasks(self):
        return self.page.evaluate("() => JSON.parse(JSON.stringify(todos))")

    def add_task(self, text, category=None, due=None, time=None, repeat=None):
        page = self.page
        page.fill("#new-todo", text)
        page.fill("#new-category", category or "")
        if due is not None:
            page.fill("#new-due", due)
        if time is not None:
            page.fill("#new-time", time)
        if repeat is not None:
            page.select_option("#new-repeat", repeat)
        page.click("#todo-form button[type=submit]")
        page.wait_for_function("(text) => todos.some(t => t.text === text)", arg=text)

    def pending_row(self, text):
        return (
            self.page.locator("#todo-list > li:not(.completed)")
            .filter(has_text=text)
            .first
        )

    def completed_row(self, text):
        return (
            self.page.locator("#todo-list > li.completed")
            .filter(has_text=text)
            .first
        )

    def checkbox(self, row):
        return row.locator("input[type=checkbox]").first

    # ---------- tests ----------

    def test_loads_under_strict_csp(self):
        response = self.page.request.get(f"{self.base}/index.html")
        self.assertIn("default-src 'self'", response.headers.get("content-security-policy", ""))
        self.assertEqual(response.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(response.headers.get("x-frame-options"), "DENY")
        self.assertEqual(response.headers.get("referrer-policy"), "no-referrer")

        self.assertEqual(self.page.title(), "All Done!")
        self.assertEqual(self.page.locator("h1").text_content(), "All Done!")
        self.assertEqual(self.page.locator("style").count(), 0)
        self.assertEqual(self.page.locator("script:not([src])").count(), 0)
        self.assertIsNone(self.page.locator("#todo-list").get_attribute("aria-live"))

        content_type = self.page.evaluate(
            "() => fetch('manifest.webmanifest').then(r => r.headers.get('content-type'))"
        )
        self.assertIn("manifest", content_type)

    def test_add_edit_and_persist(self):
        tomorrow = (dt.date.today() + dt.timedelta(days=1)).isoformat()
        self.add_task(
            "Write report",
            category="Work",
            due=tomorrow,
            time="09:30",
            repeat="weekly",
        )
        task = self.tasks()[0]
        self.assertEqual(task["due"], tomorrow)
        self.assertEqual(task["dueTime"], "09:30")
        self.assertEqual(task["category"], "Work")
        self.assertEqual(task["repeat"], "weekly")

        self.page.reload(wait_until="load")
        self.page.wait_for_selector("#todo-form")
        self.assertEqual(len(self.tasks()), 1)
        self.assertEqual(self.tasks()[0]["text"], "Write report")

        self.page.locator('button[aria-label="Edit Write report"]').click()
        self.page.fill(".edit-text", "Write final report")
        new_due = (dt.date.today() + dt.timedelta(days=3)).isoformat()
        self.page.fill(".edit-due", new_due)
        self.page.fill(".edit-time", "14:45")
        self.page.fill(".edit-category", "Finance")
        self.page.select_option(".edit-repeat", "monthly")
        self.page.click(".edit-form .btn-save")
        self.page.wait_for_function("() => editingId === null")

        task = self.tasks()[0]
        self.assertEqual(task["text"], "Write final report")
        self.assertEqual(task["due"], new_due)
        self.assertEqual(task["dueTime"], "14:45")
        self.assertEqual(task["category"], "Finance")
        self.assertEqual(task["repeat"], "monthly")
        self.assertEqual(task["repeatDay"], dt.date.fromisoformat(new_due).day)

        # Category colors must not use inline styles under the CSP.
        self.assertFalse(self.page.locator(".cat").first.evaluate("n => n.hasAttribute('style')"))

    def test_theme_toggle_and_persist(self):
        initial = self.page.evaluate("() => document.documentElement.dataset.theme")
        self.page.click("#theme-toggle")
        toggled = "light" if initial == "dark" else "dark"
        self.assertEqual(
            self.page.evaluate("() => document.documentElement.dataset.theme"), toggled
        )
        self.assertEqual(self.page.evaluate("() => localStorage.getItem('theme')"), toggled)

        self.page.reload(wait_until="load")
        self.page.wait_for_selector("#todo-form")
        self.assertEqual(
            self.page.evaluate("() => document.documentElement.dataset.theme"), toggled
        )

    def test_search_and_bulk_actions(self):
        self.add_task("Alpha task", category="Work")
        self.add_task("Beta task", category="Home")

        self.page.fill("#task-search", "alpha")
        visible = self.page.locator("#todo-list > li:not(.empty)").count()
        self.assertEqual(visible, 1)

        self.page.fill("#task-search", "nothing-matches")
        self.assertIn(
            "No tasks match",
            self.page.locator("#todo-list .empty").text_content(),
        )
        self.page.fill("#task-search", "")

        self.page.click("#complete-visible")
        self.page.wait_for_function("() => todos.every(t => t.done)")
        self.assertIn("Completed 2 visible tasks", self.page.locator("#toast-message").text_content())

        self.page.get_by_role("button", name="Done", exact=True).click()
        self.page.click("#delete-visible")
        self.page.wait_for_function("() => todos.length === 0")
        self.assertFalse(self.page.locator("#toast-action").is_hidden())

        self.page.locator("#toast-action").click()
        self.page.wait_for_function("() => todos.length === 2")
        self.assertEqual(sum(1 for t in self.tasks() if t["done"]), 2)

    def test_delete_undo_restores_position(self):
        for name in ("First", "Second", "Third"):
            self.add_task(name)

        self.page.locator('button[aria-label="Delete Second"]').click()
        self.page.wait_for_function("() => todos.length === 2")
        self.page.locator("#toast-action").click()
        self.page.wait_for_function("() => todos.length === 3")
        self.assertEqual([t["text"] for t in self.tasks()], ["First", "Second", "Third"])

    def test_daily_recurrence_and_undo(self):
        today = dt.date.today().isoformat()
        self.add_task("Daily standup", due=today, time="09:30", repeat="daily")
        self.checkbox(self.pending_row("Daily standup")).click()
        self.page.wait_for_function("() => todos.filter(t => t.text === 'Daily standup').length === 2")

        copies = [t for t in self.tasks() if t["text"] == "Daily standup"]
        pending = [t for t in copies if not t["done"]][0]
        completed = [t for t in copies if t["done"]][0]
        self.assertEqual(pending["due"], (dt.date.today() + dt.timedelta(days=1)).isoformat())
        self.assertEqual(pending["dueTime"], "09:30")
        self.assertEqual(completed["dueTime"], "09:30")
        self.assertEqual(completed["spawnedId"], pending["id"])

        self.checkbox(self.completed_row("Daily standup")).click()
        self.page.wait_for_function("() => todos.filter(t => t.text === 'Daily standup').length === 1")

    def test_monthly_anchor_days_and_skipped_catchup(self):
        today = dt.date.today()
        year = today.year if today < dt.date(today.year, 1, 31) else today.year + 1
        jan31 = dt.date(year, 1, 31)
        feb_last = dt.date(year, 2, calendar.monthrange(year, 2)[1])
        mar31 = dt.date(year, 3, 31)

        shifted = self.page.evaluate(
            """([jan31, febLast]) => ({
                first: shiftMonths(jan31, 1, 31),
                second: shiftMonths(febLast, 1, 31),
                catchup: nextDueFor({ due: '2000-01-01', repeat: 'daily', repeatDay: null })
            })""",
            [jan31.isoformat(), feb_last.isoformat()],
        )
        self.assertEqual(shifted["first"], feb_last.isoformat())
        self.assertEqual(shifted["second"], mar31.isoformat())
        self.assertEqual(shifted["catchup"], (today + dt.timedelta(days=1)).isoformat())

        self.add_task("Rent", due=jan31.isoformat(), repeat="monthly")
        self.checkbox(self.pending_row("Rent")).click()
        self.page.wait_for_function(
            "(due) => todos.some(t => !t.done && t.due === due)", arg=feb_last.isoformat()
        )
        self.assertEqual([t for t in self.tasks() if not t["done"]][0]["repeatDay"], 31)

        self.checkbox(self.pending_row("Rent")).click()
        self.page.wait_for_function(
            "(due) => todos.some(t => !t.done && t.due === due)", arg=mar31.isoformat()
        )
        self.assertEqual([t for t in self.tasks() if not t["done"]][0]["repeatDay"], 31)

    def test_keyboard_reorder_announces_position(self):
        self.add_task("First")
        self.add_task("Second")
        first_id = self.tasks()[0]["id"]
        self.page.evaluate("id => document.getElementById('drag-' + id).focus()", first_id)
        self.page.keyboard.press("ArrowDown")
        self.page.wait_for_function("() => todos[0].text === 'Second'")
        self.page.wait_for_function(
            "() => document.getElementById('a11y-status').textContent.includes('position 2 of 2')"
        )

        self.assertIn(
            "position 2 of 2",
            self.page.locator("#a11y-status").text_content(),
        )
        self.assertEqual(
            self.page.locator(f"#drag-{first_id}").get_attribute("aria-describedby"),
            "reorder-help",
        )

    def test_export_and_import(self):
        self.add_task("Backup me", category="Work")

        self.page.click("#settings-toggle")
        with self.page.expect_download() as download_info:
            self.page.click("#export-btn")
        download = download_info.value
        exported = json.loads(Path(download.path()).read_text(encoding="utf-8"))
        self.assertEqual(exported["app"], "alldone")
        self.assertEqual(exported["version"], 1)
        self.assertEqual(len(exported["todos"]), 1)
        self.assertEqual(exported["todos"][0]["text"], "Backup me")

        with tempfile.TemporaryDirectory() as tmp:
            import_path = Path(tmp) / "import.json"
            import_path.write_text(
                json.dumps(
                    {
                        "app": "alldone",
                        "version": 1,
                        "todos": [
                            {
                                "id": "imported-1",
                                "text": "Imported task",
                                "done": False,
                                "createdAt": 1,
                                "due": dt.date.today().isoformat(),
                                "dueTime": "12:00",
                                "category": "Imported",
                                "repeat": "none",
                                "spawnedId": None,
                                "subtasks": [],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            self.page.click("#settings-toggle")
            self.page.set_input_files("#import-file", str(import_path))
            self.page.wait_for_selector("#import-dialog[open]")
            self.page.click("#import-replace")
            self.page.wait_for_function("() => todos.length === 1")
            self.assertEqual(self.tasks()[0]["text"], "Imported task")
            self.assertEqual(self.tasks()[0]["dueTime"], "12:00")

            merge_path = Path(tmp) / "merge.json"
            merge_path.write_text(
                json.dumps(
                    {
                        "todos": [
                            {"id": "imported-1", "text": "Duplicate", "done": False},
                            {"id": "imported-2", "text": "Merged task", "done": False},
                        ]
                    }
                ),
                encoding="utf-8",
            )

            self.page.click("#settings-toggle")
            self.page.set_input_files("#import-file", str(merge_path))
            self.page.wait_for_selector("#import-dialog[open]")
            self.page.click("#import-merge")
            self.page.wait_for_function("() => todos.length === 2")
            self.assertEqual(
                sorted(t["text"] for t in self.tasks()), ["Imported task", "Merged task"]
            )

    def test_multi_tab_storage_sync(self):
        second = self.context.new_page()
        second.goto(f"{self.base}/index.html", wait_until="load")
        second.wait_for_selector("#todo-form")

        self.add_task("Shared task")
        second.wait_for_function("() => todos.length === 1")
        self.assertEqual(second.evaluate("() => todos[0].text"), "Shared task")
        second.close()

    def test_storage_failure_shows_warning(self):
        self.page.evaluate("() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; }")
        self.add_task("Unsaved task")
        self.assertTrue(self.page.locator("#storage-warning").is_visible())
        self.assertIn("Unsaved task", self.page.locator("#todo-list").text_content())

    def test_migration_and_corrupt_backup(self):
        legacy = json.dumps([{"id": "legacy-1", "text": "Legacy task", "done": False}])
        context = self.make_context(
            init_script=f"localStorage.setItem('todos.v1', {json.dumps(legacy)});"
        )
        page = context.new_page()
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.wait_for_selector("#todo-form")
        self.assertIn("Legacy task", page.locator("#todo-list").text_content())
        self.assertIsNone(page.evaluate("() => localStorage.getItem('todos.v1')"))
        self.assertEqual(
            page.evaluate("() => JSON.parse(localStorage.getItem('todos.v2')).length"), 1
        )
        context.close()

        context = self.make_context(init_script="localStorage.setItem('todos.v2', '{bad json');")
        page = context.new_page()
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.wait_for_selector("#todo-form")
        keys = page.evaluate("() => Object.keys(localStorage)")
        self.assertTrue(any(key.startswith("todos.corrupt.") for key in keys))
        self.assertIn("couldn't be read", page.locator("#toast-message").text_content())
        context.close()

    def test_reminders_notify_once_per_due_time(self):
        self.page.evaluate(
            """() => {
                const d = new Date(Date.now() - 5 * 60000);
                const pad = n => String(n).padStart(2, '0');
                todos.push({
                    id: 'reminder-test',
                    text: 'Submit report',
                    done: false,
                    createdAt: Date.now(),
                    due: todayStr(),
                    dueTime: pad(d.getHours()) + ':' + pad(d.getMinutes()),
                    category: '',
                    repeat: 'none',
                    repeatDay: null,
                    spawnedId: null,
                    subtasks: []
                });
                save();
                render();

                window.__notes = [];
                class FakeNotification {
                    static permission = 'granted';
                    constructor(title, options) {
                        window.__notes.push({ title, options });
                    }
                    close() {}
                }
                Object.defineProperty(window, 'Notification', {
                    value: FakeNotification,
                    configurable: true
                });
                reminderEnabled = true;
                notified = {};
                checkReminders();
            }"""
        )
        notes = self.page.evaluate("() => window.__notes")
        self.assertEqual(len(notes), 1)
        self.assertIn("Submit report", notes[0]["options"]["body"])

        self.page.evaluate("() => checkReminders()")
        self.assertEqual(self.page.evaluate("() => window.__notes.length"), 1)

    def test_service_worker_offline_reload(self):
        context = self.make_context(service_workers="allow")
        page = context.new_page()
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.evaluate("() => navigator.serviceWorker.ready.then(() => true)")
        page.wait_for_timeout(500)

        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("h1")
        self.assertEqual(page.locator("h1").text_content(), "All Done!")
        context.close()


if __name__ == "__main__":
    unittest.main()
