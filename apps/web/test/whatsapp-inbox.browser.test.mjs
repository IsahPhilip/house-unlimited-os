import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  createInboxFixture,
  fixtureIds as id,
} from "./whatsapp-inbox.fixture.mjs";

async function eventually(check, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
  let latest;
  do {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      latest = error;
    }
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error(description, { cause: latest });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function chromium() {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;
  return [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find(existsSync);
}

async function connect(debugUrl, cleanup) {
  const socket = new WebSocket(debugUrl);
  cleanup(() => socket.close());
  await once(socket, "open", { signal: AbortSignal.timeout(5000) });
  let id = 0;
  const calls = new Map();
  socket.addEventListener("message", ({ data }) => {
    const response = JSON.parse(data);
    const pending = calls.get(response.id);
    if (!pending) return;
    calls.delete(response.id);
    clearTimeout(pending.timer);
    if (response.error) pending.reject(new Error(response.error.message));
    else pending.resolve(response.result);
  });
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const request = ++id;
      const timer = setTimeout(() => {
        calls.delete(request);
        reject(new Error(`Browser command timed out: ${method}`));
      }, 8000);
      calls.set(request, { resolve, reject, timer });
      socket.send(JSON.stringify({ id: request, method, params }));
    });
}

test(
  "the authenticated inbox works through Next.js on desktop, tablet and mobile",
  { timeout: 180000 },
  async (context) => {
    const browserPath = chromium();
    assert(browserPath, "Set BROWSER_PATH to a Chromium browser executable.");
    const { endpoint, state } = createInboxFixture();
    const backendPort = await listen(endpoint);
    context.after(() => {
      endpoint.closeAllConnections();
      endpoint.close();
    });
    const reserved = createServer();
    const port = await listen(reserved);
    await new Promise((resolve) => reserved.close(resolve));
    const site = `http://127.0.0.1:${port}`;
    const cwd = fileURLToPath(new URL("../", import.meta.url));
    const next = spawn(
      process.execPath,
      [
        fileURLToPath(import.meta.resolve("next/dist/bin/next")),
        "dev",
        "-H",
        "127.0.0.1",
        "-p",
        String(port),
      ],
      {
        cwd,
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...process.env,
          API_INTERNAL_URL: `http://127.0.0.1:${backendPort}`,
          NEXT_TELEMETRY_DISABLED: "1",
        },
      },
    );
    next.stderr.resume();
    context.after(() => {
      if (next.exitCode !== null || next.signalCode !== null) return;
      if (process.platform === "win32" && next.pid) {
        try {
          execFileSync("taskkill.exe", ["/PID", String(next.pid), "/T", "/F"], {
            windowsHide: true,
            stdio: "ignore",
          });
          return;
        } catch {
          // The process may have exited while the test was cleaning up.
        }
      }
      next.kill();
    });
    await eventually(
      async () => {
        const response = await fetch(`${site}/login`, {
          signal: AbortSignal.timeout(2000),
        });
        await response.body?.cancel();
        return response.ok;
      },
      "Next.js did not start",
      45000,
    );

    const agent = { headers: { cookie: "inbox_fixture=agent" } };
    const viewer = { headers: { cookie: "inbox_fixture=viewer" } };
    assert.equal((await fetch(`${site}/whatsapp`, viewer)).status, 404);
    assert.equal((await fetch(`${site}/whatsapp/review`, agent)).status, 404);
    assert.equal(
      (await fetch(`${site}/api/crm/whatsapp/conversations`, viewer)).status,
      403,
    );

    const tempRoot = await realpath(tmpdir());
    const profile = await mkdtemp(join(tempRoot, "house-whatsapp-test-"));
    const browser = spawn(
      browserPath,
      [
        "--headless",
        "--disable-gpu",
        "--disable-background-networking",
        "--disable-extensions",
        "--no-first-run",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "about:blank",
      ],
      { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
    );
    browser.stderr.resume();
    context.after(async () => {
      browser.kill();
      if (browser.exitCode === null && browser.signalCode === null) {
        await once(browser, "exit", {
          signal: AbortSignal.timeout(4000),
        }).catch(() => {});
      }
      const target = await realpath(profile).catch(() => null);
      if (
        target &&
        dirname(target) === tempRoot &&
        basename(target).startsWith("house-whatsapp-test-")
      ) {
        await rm(target, { recursive: true, force: true, maxRetries: 5 }).catch(
          () => {},
        );
      }
    });
    const debugUrl = await eventually(async () => {
      const [debugPort] = (
        await readFile(join(profile, "DevToolsActivePort"), "utf8")
      ).split(/\r?\n/);
      const tabs = await (
        await fetch(`http://127.0.0.1:${debugPort}/json/list`, {
          signal: AbortSignal.timeout(1000),
        })
      ).json();
      return tabs.find((tab) => tab.type === "page")?.webSocketDebuggerUrl;
    }, "Chromium did not expose a DevTools page");
    const cmd = await connect(debugUrl, context.after.bind(context));
    const evaluate = async (expression) => {
      const evaluated = await cmd("Runtime.evaluate", {
        expression,
        returnByValue: true,
      });
      if (evaluated.exceptionDetails)
        throw new Error(
          evaluated.exceptionDetails.exception?.description ??
            "Browser evaluation failed",
        );
      return evaluated.result.value;
    };
    const text = (value) =>
      eventually(
        () =>
          evaluate(
            `document.body?.innerText.includes(${JSON.stringify(value)})`,
          ),
        `Expected to see ${value}`,
      );
    const selector = (value) =>
      eventually(
        () => evaluate(`!!document.querySelector(${JSON.stringify(value)})`),
        `Missing element ${value}`,
      );
    const click = async (value) => {
      await selector(value);
      await evaluate(
        `document.querySelector(${JSON.stringify(value)}).click()`,
      );
    };
    const clickText = (value) =>
      eventually(
        () =>
          evaluate(`
    (() => {
      const button = [...document.querySelectorAll('button')].find((el) => el.innerText.trim() === ${JSON.stringify(value)} && !el.disabled && el.getClientRects().length);
      if (!button) return false;
      button.click();
      return true;
    })()`),
        `Button unavailable: ${value}`,
      );
    const set = async (selectorText, value) => {
      await selector(selectorText);
      await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selectorText)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    })()`);
    };
    const visit = (route) => cmd("Page.navigate", { url: site + route });
    const viewport = (width) =>
      cmd("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
    const session = (role) =>
      cmd("Network.setCookie", {
        url: site,
        name: "inbox_fixture",
        value: role,
        httpOnly: true,
      });

    try {
      await viewport(1440);
      await session("manager");
      await visit("/dashboard");
      await text("CRM performance");
      await selector('nav[aria-label="Main navigation"] a[href="/whatsapp"]');
      await eventually(
        () =>
          evaluate(
            `document.querySelector('nav a[href="/whatsapp"]').textContent.includes('2 unread messages')`,
          ),
        "Sidebar unread count missing",
      );
      await click('nav a[href="/whatsapp"]');
      await text("Sample Customer");
      await set('input[type="search"]', "slow");
      await eventually(
        () => state.calls.some(({ query }) => query.q === "slow"),
        "Debounced search did not reach the server",
      );
      await set('input[type="search"]', "nothing");
      await text("No conversations match");
      await sleep(1500);
      assert.equal(
        await evaluate(`document.body.innerText.includes('Stale search row')`),
        false,
      );
      await set('input[type="search"]', "");
      await text("Sample Customer");
      await set('section[aria-label="Conversations"] select', "mine");
      await eventually(
        () =>
          state.calls.some(
            ({ query }) => query.assignedToMe === "true" && query.page === "1",
          ),
        "Assignment filter missing",
      );
      await click('button[aria-label="Next page"]');
      await text("Page 2 of 2");
      await click('button[aria-label="Previous page"]');
      await text("Sample Customer");
      await click(`a[href="/whatsapp/${id.alpha}"]`);
      await text("Viewing enquiry");
      await text("Attachment unavailable");
      assert.equal(
        await evaluate(
          `!!document.querySelector('img[src="fixture-untrusted"]')`,
        ),
        false,
      );
      assert.equal(
        await evaluate(
          `document.querySelector('#whatsapp-customer-details').getClientRects().length`,
        ),
        1,
      );
      await text("Lekki Phase 1");
      await set("header label select", id.leadB);
      await selector(`a[href="/leads/${id.leadB}"]`);
      await set("header label select", id.leadA);
      await clickText("Load older messages");
      await text("Earlier appointment");
      assert.equal(state.marked.length, 0);
      assert(
        await evaluate(
          `document.querySelector('[aria-label="Message timeline"]').innerText.indexOf('Earlier appointment') < document.querySelector('[aria-label="Message timeline"]').innerText.indexOf('Viewing enquiry')`,
        ),
      );
      await click('input[aria-label="Select unread message 2"]');
      await clickText("Mark selected as read (1)");
      await text("Message marked as read.");
      assert.deepEqual(state.marked, [id.read]);
      await eventually(
        () =>
          evaluate(
            `document.querySelector('nav a[href="/whatsapp"]').textContent.includes('1 unread message')`,
          ),
        "Sidebar unread count did not refresh",
      );

      await clickText("Add note");
      await set("#wa-note", "Synthetic internal note");
      await clickText("Save internal note");
      await text("The service is unavailable. Try again.");
      assert.equal(
        await evaluate(`document.querySelector('#wa-note').value`),
        "Synthetic internal note",
      );
      await clickText("Save internal note");
      await text("Internal note saved.");
      assert.deepEqual(
        state.notes.map(({ leadId }) => leadId),
        [id.leadA],
      );
      await set('select[name="assignedTo"]', "agent-2");
      await clickText("Save assignment");
      await text("Lead assignment updated.");
      assert.deepEqual(state.assignments, ["agent-2"]);
      await click(`a[href="/leads/${id.leadA}"]`);
      await eventually(
        () => evaluate(`location.pathname === '/leads/${id.leadA}'`),
        "CRM lead navigation failed",
      );
      await text("Lekki duplex");

      await viewport(900);
      await visit(`/whatsapp/${id.alpha}`);
      await text("Viewing enquiry");
      assert.equal(
        await evaluate(
          `document.querySelector('#whatsapp-customer-details').getClientRects().length`,
        ),
        0,
      );
      await click('button[aria-label="Customer details"]');
      await text("Customer details");
      await click('button[aria-label="Back to message history"]');
      await viewport(390);
      await visit("/whatsapp");
      await text("Sample Customer");
      await click(`a[href="/whatsapp/${id.alpha}"]`);
      await selector('a[aria-label="Back to conversations"]');
      await text("Viewing enquiry");
      assert(
        await evaluate("document.documentElement.scrollWidth <= innerWidth"),
      );
      await click('a[aria-label="Back to conversations"]');
      await text("Sample Customer");

      await viewport(1440);
      await click('a[href="/whatsapp/review"]');
      await text("Review Customer");
      await eventually(
        () =>
          evaluate(
            `document.querySelector('[aria-label="WhatsApp review queue"] li button')?.click(), document.querySelector('[aria-label="Selected review message"]') !== null`,
          ),
        "Review message could not be opened",
      );
      await text("Eligible CRM leads");
      await set("form select[required]", id.leadA);
      await set("form textarea", "Synthetic resolution");
      await clickText("Resolve message");
      await text("Review resolved.");
      await text("New Review Customer");
      await eventually(
        () =>
          evaluate(`(() => {
        const selected = [...document.querySelectorAll('[aria-label="WhatsApp review queue"] li button')].find((button) => button.innerText.includes('New Review Customer'));
        if (!selected) return false;
        selected.click();
        return true;
      })()`),
        "New lead review item could not be opened",
      );
      await set('input[name="propertyInterest"]', "New Property");
      await set("form textarea", "Confirmed new enquiry");
      await clickText("Resolve message");
      await text("No messages need review");
      assert.deepEqual(state.resolutions, [
        {
          action: "link",
          leadId: id.leadA,
          note: "Synthetic resolution",
        },
        {
          action: "create_lead",
          lead: { propertyInterest: "New Property" },
          note: "Confirmed new enquiry",
        },
      ]);

      await session("agent");
      await visit("/whatsapp");
      await text("Sample Customer");
      assert.equal(
        await evaluate(
          `!!document.querySelector('a[href="/whatsapp/review"]')`,
        ),
        false,
      );
      await click(`a[href="/whatsapp/${id.alpha}"]`);
      await selector('button[aria-label="Refresh conversation"]');
      await text("<img src=fixture-untrusted> Viewing enquiry");
      state.conversationDenied = true;
      await click('button[aria-label="Refresh conversation"]');
      await text("This item is no longer available to you.");
      assert.equal(
        await evaluate(`document.body.innerText.includes('<img src=fixture-untrusted> Viewing enquiry')`),
        false,
      );
      await eventually(() => evaluate(`!document.querySelector('a[data-thread-id="${id.alpha}"]')`), "Inaccessible conversation remained in the list");
      state.expired = true;
      await click('button[aria-label="Refresh conversations"]');
      await eventually(
        () => evaluate("location.pathname === '/login'"),
        "Expired session was not redirected",
      );
      assert.equal(
        await evaluate(`document.body.innerText.includes('Sample Customer')`),
        false,
      );
    } finally {
      await cmd("Browser.close").catch(() => {});
    }
  },
);
