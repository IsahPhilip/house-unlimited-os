import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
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

async function reservePort() {
  const reserved = createServer();
  const port = await listen(reserved);
  await new Promise((resolve) => reserved.close(resolve));
  return port;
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

async function startWeb(context, backendPort, port = undefined) {
  port ??= await reservePort();
  const site = `http://127.0.0.1:${port}`;
  const workspace = fileURLToPath(new URL("../", import.meta.url));
  const root = join(workspace, ".next");
  await mkdir(root, { recursive: true });
  const cwd = await mkdtemp(join(root, "workspace-browser-"));
  // The user's dev server may already own the workspace's dev lock and generated types.
  await Promise.all(
    [
      "src",
      "public",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
      "package.json",
    ]
      .filter((entry) => existsSync(join(workspace, entry)))
      .map((entry) =>
        cp(join(workspace, entry), join(cwd, entry), { recursive: true }),
      ),
  );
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
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        API_INTERNAL_URL: `http://127.0.0.1:${backendPort}`,
        HOUSE_BROWSER_MONOREPO_ROOT: resolve(workspace, "../.."),
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  let log = "";
  const remember = (chunk) => {
    log = (log + chunk.toString()).slice(-1600);
  };
  next.stdout.on("data", remember);
  next.stderr.on("data", remember);
  context.after(async () => {
    if (next.exitCode === null && next.signalCode === null) {
      if (process.platform === "win32" && next.pid) {
        try {
          execFileSync("taskkill.exe", ["/PID", String(next.pid), "/T", "/F"], {
            windowsHide: true,
            stdio: "ignore",
          });
        } catch {
          next.kill();
        }
      } else next.kill();
      if (next.exitCode === null && next.signalCode === null) {
        await once(next, "exit", { signal: AbortSignal.timeout(4000) }).catch(
          () => {},
        );
      }
    }
    const target = await realpath(cwd).catch(() => null);
    if (
      target &&
      dirname(target) === (await realpath(root)) &&
      basename(target).startsWith("workspace-browser-")
    ) {
      await rm(target, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  const ready = await eventually(
    async () => {
      if (next.exitCode !== null || next.signalCode !== null) return "exited";
      const response = await fetch(`${site}/login`, {
        signal: AbortSignal.timeout(2000),
      });
      await response.body?.cancel();
      return response.ok;
    },
    "Next.js did not start",
    45000,
  );
  if (ready === "exited")
    throw new Error(`Next.js exited before startup. ${log.trim()}`);
  return site;
}

async function startBrowser(context, site) {
  const browserPath = chromium();
  assert(browserPath, "Set BROWSER_PATH to a Chromium browser executable.");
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
      awaitPromise: true,
      returnByValue: true,
    });
    if (evaluated.exceptionDetails)
      throw new Error(
        evaluated.exceptionDetails.exception?.description ??
          "Browser evaluation failed",
      );
    return evaluated.result.value;
  };
  const text = (value, timeout) =>
    eventually(
      () =>
        evaluate(`document.body?.innerText.includes(${JSON.stringify(value)})`),
      `Expected to see ${value}`,
      timeout,
    );
  const selector = (value) =>
    eventually(
      () => evaluate(`!!document.querySelector(${JSON.stringify(value)})`),
      `Missing element ${value}`,
    );
  const click = async (value) => {
    await selector(value);
    await evaluate(`document.querySelector(${JSON.stringify(value)}).click()`);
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
  return {
    cmd,
    evaluate,
    text,
    selector,
    click,
    clickText,
    set,
    visit,
    viewport,
  };
}

test(
  "the authenticated inbox works through Next.js on desktop, tablet and mobile",
  { timeout: 180000 },
  async (context) => {
    const { endpoint, state } = createInboxFixture();
    const backendPort = await listen(endpoint);
    context.after(() => {
      endpoint.closeAllConnections();
      endpoint.close();
    });
    const site = await startWeb(context, backendPort);
    const {
      cmd,
      evaluate,
      text,
      selector,
      click,
      clickText,
      set,
      visit,
      viewport,
    } = await startBrowser(context, site);
    const agent = { headers: { cookie: "inbox_fixture=agent" } };
    const viewer = { headers: { cookie: "inbox_fixture=viewer" } };
    assert.equal((await fetch(`${site}/whatsapp`, viewer)).status, 404);
    assert.equal((await fetch(`${site}/whatsapp/review`, agent)).status, 404);
    assert.equal(
      (await fetch(`${site}/api/crm/whatsapp/conversations`, viewer)).status,
      403,
    );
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
      const arrivals = (index, providerTimestamp) => ({
        id: `c519c001-1e95-4cc9-8b2d-${String(100 + index).padStart(12, "0")}`,
        content: `Polling enquiry ${index} ${"Property details ".repeat(40)}`,
        receivedAt: new Date().toISOString(),
        providerTimestamp,
      });
      state.live.push(
        arrivals(1, "2026-01-03T11:00:00.000Z"),
        ...Array.from({ length: 6 }, (_, index) =>
          arrivals(index + 2, `2026-01-03T13:0${index}:00.000Z`),
        ),
      );
      await text("Polling enquiry 7", 25_000);
      await eventually(
        () =>
          evaluate(
            `document.querySelector('nav a[href="/whatsapp"]').textContent.includes('8 unread messages')`,
          ),
        "The badge did not poll for new unread messages",
        25_000,
      );
      assert.equal(
        await evaluate(
          `document.body.innerText.includes('new WhatsApp messages received')`,
        ),
        false,
      );
      const timeline = `document.querySelector('[aria-label="Message timeline"]')`;
      assert.equal(
        await evaluate(
          `${timeline}.querySelectorAll('[data-message-id]').length`,
        ),
        10,
      );
      assert(
        await evaluate(
          `${timeline}.innerText.indexOf('Polling enquiry 1') < ${timeline}.innerText.indexOf('Viewing enquiry')`,
        ),
      );
      assert(
        await evaluate(
          `${timeline}.scrollHeight - ${timeline}.scrollTop - ${timeline}.clientHeight <= 64`,
        ),
      );
      await evaluate(`${timeline}.scrollTop = 0`);
      const anchor = await evaluate(
        `${timeline}.querySelector('[data-message-id]').getBoundingClientRect().top`,
      );
      state.live.push(arrivals(8, "2026-01-03T14:00:00.000Z"));
      await text("New messages · Jump to latest");
      assert.equal(
        await evaluate(
          `${timeline}.querySelector('[data-message-id]').getBoundingClientRect().top`,
        ),
        anchor,
      );
      await clickText("New messages · Jump to latest");
      assert(
        await evaluate(
          `${timeline}.scrollHeight - ${timeline}.scrollTop - ${timeline}.clientHeight <= 64`,
        ),
      );
      state.delayAlphaSync = true;
      const syncStart = state.calls.length;
      state.live.push(arrivals(9, "2026-01-03T14:01:00.000Z"));
      await eventually(
        () =>
          state.calls
            .slice(syncStart)
            .some(
              ({ path }) =>
                path === `/whatsapp/conversations/${id.alpha}/messages/sync`,
            ),
        "The previous conversation had no polling request in flight",
      );
      await click(`a[href="/whatsapp/${id.beta}"]`);
      await eventually(
        () =>
          evaluate(
            `location.pathname === '/whatsapp/${id.beta}' && ${timeline}?.innerText.includes('Second thread message')`,
          ),
        "Second conversation did not replace the previous timeline",
      );
      await sleep(1900);
      assert.equal(
        await evaluate(`${timeline}.innerText.includes('Polling enquiry 9')`),
        false,
      );
      state.delayAlphaSync = false;
      await click(`a[href="/whatsapp/${id.alpha}"]`);
      await eventually(
        () =>
          evaluate(
            `location.pathname === '/whatsapp/${id.alpha}' && ${timeline}?.innerText.includes('Polling enquiry 9')`,
          ),
        "Returning to the first conversation did not load its timeline",
      );

      await text("Service window closes");
      await set("#wa-reply", "Synthetic WhatsApp reply");
      await evaluate(`(() => {
        const button = document.querySelector('form[aria-label="WhatsApp reply"] button[type="submit"]');
        button.click();
        button.click();
      })()`);
      await text("The service is unavailable. Try again.");
      assert.equal(state.replyRequests.length, 1);
      assert.equal(
        await evaluate("document.querySelector('#wa-reply').value"),
        "Synthetic WhatsApp reply",
      );
      await clickText("Queue reply");
      await text("Reply queued.");
      await text("Staff reply · Simulated");
      assert.equal(state.replyRequests.length, 2);
      assert.equal(
        state.replyRequests[0].idempotencyKey,
        state.replyRequests[1].idempotencyKey,
      );
      assert.equal(
        await evaluate(
          `!!document.querySelector('[data-message-id="${state.outbound[0].id}"] input')`,
        ),
        false,
      );

      await clickText("Add note");
      await set("#wa-note", "Synthetic internal note");
      await clickText("Save internal note");
      await eventually(
        () => !state.noteFails,
        "The first note submission did not reach the fixture",
      );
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
      await set("#wa-note", "Draft remains open");
      state.notes.push({
        id: "c519c001-1e95-4cc9-8b2d-000000000062",
        conversationId: id.alpha,
        leadId: id.leadA,
        author: { id: "peer", name: "Sample colleague" },
        content: "Note from another employee",
        createdAt: new Date().toISOString(),
      });
      await text("Note from another employee", 25_000);
      assert.equal(
        await evaluate(`document.querySelector('#wa-note').value`),
        "Draft remains open",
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

      await visit("/profile");
      await text("Portfolio Manager");
      assert(
        await evaluate("document.documentElement.scrollWidth <= innerWidth"),
      );
      await visit("/settings");
      await text("General preferences");
      assert(
        await evaluate("document.documentElement.scrollWidth <= innerWidth"),
      );

      await viewport(1440);
      await visit("/whatsapp");
      await text("Sample Customer");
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
      state.resolved.delete(id.review);
      await text("Review Customer", 30_000);
      state.resolved.add(id.review);
      await text("No messages need review", 30_000);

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
      assert.equal(
        await evaluate(
          `!!document.querySelector('form[aria-label="WhatsApp reply"]')`,
        ),
        false,
      );
      state.conversationDenied = true;
      await text("This item is no longer available to you.");
      assert.equal(
        await evaluate(
          `document.body.innerText.includes('<img src=fixture-untrusted> Viewing enquiry')`,
        ),
        false,
      );
      await eventually(
        () =>
          evaluate(
            `!document.querySelector('a[data-thread-id="${id.alpha}"]')`,
          ),
        "Inaccessible conversation remained in the list",
      );
      state.expired = true;
      await eventually(
        () => evaluate("location.pathname === '/login'"),
        "Expired session was not redirected",
        25_000,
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

test(
  "staff manage their profile and settings alongside the real WhatsApp inbox",
  {
    timeout: 180000,
    skip:
      !process.env.TEST_DATABASE_URL &&
      "Set TEST_DATABASE_URL to enable the PostgreSQL browser workflow",
  },
  async (context) => {
    const adminUrl = new URL(process.env.TEST_DATABASE_URL);
    assert(
      ["127.0.0.1", "localhost", "[::1]"].includes(adminUrl.hostname),
      "Browser integration tests require loopback PostgreSQL.",
    );
    const { createDatabase, operationsSchema, sql } =
      await import("@house-unlimited/database");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const { NestFactory } = await import("@nestjs/core");
    const databaseName = `house_unlimited_browser_${randomBytes(8).toString("hex")}`;
    const admin = createDatabase(adminUrl.href);
    let database;
    let created = false;
    let app;
    context.after(async () => {
      try {
        await app?.close();
        await database?.pool.end();
        if (created)
          await admin.db.execute(
            sql`DROP DATABASE ${sql.identifier(databaseName)}`,
          );
      } finally {
        await admin.pool.end();
      }
    });
    await admin.db.execute(
      sql`CREATE DATABASE ${sql.identifier(databaseName)}`,
    );
    created = true;
    const testUrl = new URL(adminUrl);
    testUrl.pathname = `/${databaseName}`;
    database = createDatabase(testUrl.href);
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(
        new URL("../../../packages/database/drizzle/", import.meta.url),
      ),
    });
    const port = await reservePort();
    const site = `http://127.0.0.1:${port}`;
    const secret = randomBytes(32).toString("hex");
    const wabaId = "12345678";
    const phoneNumberId = "87654321";
    const env = {
      NODE_ENV: "test",
      DATABASE_URL: testUrl.href,
      BETTER_AUTH_URL: site,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      WEB_ORIGIN: site,
      WHATSAPP_WEBHOOK_ENABLED: "true",
      WHATSAPP_PROCESSOR_ENABLED: "true",
      WHATSAPP_APP_SECRET: secret,
      WHATSAPP_WEBHOOK_VERIFY_TOKEN: randomBytes(24).toString("hex"),
      WHATSAPP_WABA_ID: wabaId,
      WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
      WHATSAPP_OUTBOUND_ENABLED: "true",
      WHATSAPP_OUTBOUND_MODE: "mock",
      WHATSAPP_AUTOMATION_ENABLED: "false",
      WHATSAPP_GRAPH_API_VERSION: "v24.0",
      WHATSAPP_TEST_RECIPIENTS: "",
    };
    const prior = Object.fromEntries(
      Object.keys(env).map((name) => [name, process.env[name]]),
    );
    const password = randomBytes(20).toString("hex");
    let agentId;
    try {
      Object.assign(process.env, env);
      const { AppModule } = await import("../../api/dist/app.module.js");
      const { configureHttp } = await import("../../api/dist/config/http.js");
      const { AuthService } =
        await import("../../api/dist/auth/auth.service.js");
      app = await NestFactory.create(AppModule, {
        bodyParser: false,
        logger: false,
        abortOnError: false,
      });
      configureHttp(app);
      await app.listen(0, "127.0.0.1");
      for (const [role, name, email] of [
        ["sales_manager", "Integration Manager", "manager@example.test"],
        ["sales_executive", "Integration Representative", "agent@example.test"],
      ]) {
        const { user } = await app.get(AuthService).auth.api.createUser({
          body: { email, password, name, role },
        });
        if (role === "sales_executive") agentId = user.id;
      }
    } finally {
      for (const [name, value] of Object.entries(prior)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    const backendPort = app.getHttpServer().address().port;
    await startWeb(context, backendPort, port);
    const manager = await startBrowser(context, site);
    const agent = await startBrowser(context, site);
    async function login(browser, email) {
      await browser.viewport(1440);
      await browser.visit("/login");
      await browser.selector("#email");
      const status = await browser.evaluate(`fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(${JSON.stringify({ email, password, rememberMe: false })})
      }).then(({ status }) => status)`);
      assert.equal(
        status,
        200,
        "The real Better Auth login must establish a browser session",
      );
      await browser.visit("/dashboard");
      await browser.text("CRM performance", 45_000);
      await browser.click('nav a[href="/whatsapp"]');
      await browser.text("No conversations yet");
    }
    await login(manager, "manager@example.test");
    await login(agent, "agent@example.test");
    await database.db.insert(operationsSchema.employees).values({
      employeeCode: "BROWSER-ACCOUNT",
      fullName: "Integration Manager",
      workEmail: "manager@example.test",
      department: "Portfolio Operations",
      jobTitle: "Portfolio Manager",
      hiredOn: "2024-11-19",
    });
    await manager.click('summary[aria-label="Account menu"]');
    await manager.click('details[open] a[href="/profile"]');
    await manager.text("Portfolio Manager");
    await manager.text("Portfolio Operations");
    await manager.clickText("Edit profile");
    await manager.set('input[name="fullName"]', "Profile Integration Manager");
    await manager.set('input[name="phone"]', "+12025550180");
    await manager.clickText("Save changes");
    await manager.text("Profile updated.");
    await manager.text("+12025550180");
    await manager.clickText("Profile photo");
    await manager.selector('input[name="photo"]');
    await manager.evaluate(`(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 24;
      const context = canvas.getContext("2d");
      context.fillStyle = "#005555";
      context.fillRect(0, 0, 24, 24);
      const photo = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const transfer = new DataTransfer();
      transfer.items.add(new File([photo], "profile-fixture.png", {type:"image/png"}));
      const input = document.querySelector('input[name="photo"]');
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", {bubbles:true}));
    })()`);
    await manager.clickText("Save photo");
    await manager.text("Profile photo updated.");
    await manager.selector('img[src*="/api/crm/staff/account/avatar"]');
    await manager.click('summary[aria-label="Account menu"]');
    await manager.click('details[open] a[href="/settings"]');
    await manager.set('input[name="displayName"]', "Portfolio Manager");
    await manager.set('input[name="timezone"]', "Europe/London");
    await manager.clickText("Save changes");
    await manager.text("Settings saved.");
    await manager.click(
      'nav[aria-label="Settings sections"] a[href="/settings?section=appearance"]',
    );
    await manager.click('input[name="theme"][value="dark"]');
    await manager.clickText("Save changes");
    await manager.text("Settings saved.");
    await manager.selector('.workspace-shell[data-theme="dark"]');
    await manager.visit("/settings?section=security");
    await manager.text("Current session");
    await manager.selector('.workspace-shell[data-theme="dark"]');
    assert.equal(
      await manager.evaluate(
        `!!document.querySelector('nav[aria-label="Settings sections"] a[href="/settings?section=admin"]')`,
      ),
      false,
    );
    await manager.click(
      'nav[aria-label="Main navigation"] a[href="/whatsapp"]',
    );
    await manager.text("No conversations yet");
    const message = "Synthetic live property enquiry";
    const payload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: wabaId,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                contacts: [
                  {
                    wa_id: "12025550170",
                    profile: { name: "Integration Customer" },
                  },
                ],
                messages: [
                  {
                    from: "12025550170",
                    id: "integration-browser-inbound",
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: "text",
                    text: { body: message },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const received = await fetch(
      `http://127.0.0.1:${backendPort}/webhooks/whatsapp`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`,
        },
        body: payload,
      },
    );
    assert.equal(received.status, 200);
    assert.deepEqual(await received.json(), { accepted: 1, duplicates: 0 });
    await manager.text(message, 25_000);
    await manager.text("New WhatsApp message received", 25_000);
    await manager.click("a[data-thread-id]");
    await manager.text("View CRM lead", 30_000);
    assert.equal(
      await agent.evaluate(
        `document.body.innerText.includes(${JSON.stringify(message)})`,
      ),
      false,
    );
    await manager.click('input[aria-label="Select unread message 1"]');
    await manager.clickText("Mark selected as read (1)");
    await manager.text("Message marked as read.");
    await manager.text("Service window closes");
    await manager.set("#wa-reply", "Browser mock WhatsApp reply");
    await manager.clickText("Queue reply");
    await manager.text("Reply queued.");
    await manager.text("Browser mock WhatsApp reply");
    await manager.text("Staff reply · Simulated");
    await eventually(
      () =>
        manager.evaluate(
          `[...document.querySelectorAll('[data-message-id]')].some((item) => item.innerText.includes('Browser mock WhatsApp reply') && item.innerText.includes('Accepted') && !item.querySelector('input'))`,
        ),
      "The simulated reply did not update to accepted",
      25_000,
    );
    await manager.clickText("Add note");
    await manager.set("#wa-note", "Browser integration staff note");
    await manager.clickText("Save internal note");
    await manager.text("Internal note saved.");
    await manager.set('select[name="assignedTo"]', agentId);
    await manager.clickText("Save assignment");
    await manager.text("Lead assignment updated.");
    await agent.text(message, 25_000);
    await agent.click("a[data-thread-id]");
    await agent.selector('input[aria-label="Select unread message 1"]');
    await agent.clickText("Internal notes");
    await agent.text("Browser integration staff note");
    await manager.set('select[name="assignedTo"]', "");
    await manager.clickText("Save assignment");
    await agent.text("This item is no longer available to you.", 25_000);
    assert.equal(
      await agent.evaluate(
        `document.body.innerText.includes('Browser integration staff note')`,
      ),
      false,
    );
    await Promise.all(
      [manager, agent].map(({ cmd }) => cmd("Browser.close").catch(() => {})),
    );
  },
);
