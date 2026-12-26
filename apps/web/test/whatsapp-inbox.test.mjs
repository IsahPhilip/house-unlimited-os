import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CrmRequestError,
  crmRequest,
  WORKSPACE_SESSION_ENDED,
} from "../src/lib/crm.ts";
import {
  getVisibleNavigation,
  WHATSAPP_REVIEW_PERMISSIONS,
} from "../src/lib/navigation.ts";
import {
  canReplyToLead,
  conversationListPath,
  deliveryLabels,
  historyPath,
  mergeMessages,
  messageReadIds,
} from "../src/lib/whatsapp-inbox.ts";
import { inboxIntervals, pollInbox } from "../src/lib/inbox-polling.ts";
import {
  defaultAccountPreferences,
  workspaceFormatters,
} from "../src/lib/account.ts";

test("workspace date preferences change displayed time without shifting a calendar date", () => {
  const lagos = workspaceFormatters({
    ...defaultAccountPreferences,
    dateFormat: "iso",
  });
  const california = workspaceFormatters({
    ...defaultAccountPreferences,
    timezone: "America/Los_Angeles",
    dateFormat: "iso",
    timeFormat: "12h",
    language: "en-US",
  });
  assert.equal(lagos.dateOnly("2026-01-01T00:15:00Z"), "2026-01-01");
  assert.equal(california.dateOnly("2026-01-01T00:15:00Z"), "2025-12-31");
  assert.equal(california.dateOnly("2026-01-01"), "2026-01-01");
  assert.match(california.timeOnly("2026-01-01T00:15:00Z"), /4:15\s*PM/);
});

test("inbox navigation follows CRM read permissions and review requires management access", () => {
  const agent = ["leads:read:assigned", "leads:update:assigned"];
  assert(getVisibleNavigation(agent).some(({ href }) => href === "/whatsapp"));
  assert(
    !getVisibleNavigation(["finance:record"]).some(({ href }) =>
      href.startsWith("/whatsapp"),
    ),
  );
  assert(
    !WHATSAPP_REVIEW_PERMISSIONS.every((permission) =>
      agent.includes(permission),
    ),
  );
});

test("conversation filters are sent to the server and assignment filters stay exclusive", () => {
  const filters = {
    q: "Lekki & Ajah",
    page: 2,
    view: "mine",
    status: "qualified",
    employee: "employee-1",
  };
  const mine = new URL(conversationListPath(filters), "http://localhost")
    .searchParams;
  assert.equal(mine.get("q"), "Lekki & Ajah");
  assert.equal(mine.get("page"), "2");
  assert.equal(mine.get("leadStatus"), "qualified");
  assert.equal(mine.get("assignedToMe"), "true");
  assert.equal(mine.get("assignedTo"), null);
  const staff = new URL(
    conversationListPath({ ...filters, view: "review", page: 1 }),
    "http://localhost",
  ).searchParams;
  assert.equal(staff.get("needsReview"), "true");
  assert.equal(staff.get("assignedTo"), "employee-1");
  assert.equal(
    new URL(historyPath("thread", "A-_b"), "http://localhost").searchParams.get(
      "cursor",
    ),
    "A-_b",
  );
});

test("receipts include only explicitly selected unread IDs", () => {
  const first = { id: "first", read: true };
  const second = { id: "second", read: false };
  const third = { id: "third", read: false };
  const messages = [
    first,
    second,
    third,
    { id: "staff-reply", read: false, direction: "outbound" },
  ];
  assert.deepEqual(
    messageReadIds(
      new Set(["third", "first", "not-loaded", "staff-reply"]),
      messages,
    ),
    ["third"],
  );
});

test("reply controls require current lead update access and label provider acceptance distinctly", () => {
  const lead = { id: "example-lead", assignedTo: { id: "representative" } };
  assert.equal(canReplyToLead(["leads:read:all"], "manager", lead), false);
  assert.equal(
    canReplyToLead(["leads:update:assigned"], "representative", lead),
    true,
  );
  assert.equal(
    canReplyToLead(["leads:update:assigned"], "other-staff", lead),
    false,
  );
  assert.equal(canReplyToLead(["leads:update:all"], "manager", lead), true);
  assert.equal(
    canReplyToLead(["leads:update:all"], "manager", undefined),
    false,
  );
  assert.equal(deliveryLabels.accepted, "Accepted");
  assert.equal(deliveryLabels.delivered, "Delivered");
  assert.equal(deliveryLabels.unknown_delivery, "Delivery unknown");
});

test("incremental messages merge by ID and sort late messages with PostgreSQL precision", () => {
  const at = "2026-04-01T00:00:00.000Z";
  const first = {
    id: "a",
    providerTimestamp: at,
    receivedAt: at,
    cursorProvider: "2026-04-01T00:00:00.000000Z",
  };
  const late = {
    ...first,
    id: "c",
    cursorProvider: "2026-04-01T00:00:00.000001Z",
  };
  const latest = {
    ...first,
    id: "b",
    cursorProvider: "2026-04-01T00:00:00.000002Z",
  };
  assert.deepEqual(
    mergeMessages([first, latest], [late, { ...latest, read: true }]),
    [first, late, { ...latest, read: true }],
  );
});

function pollingEnvironment(context) {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  context.mock.method(Math, "random", () => 0.5);
  const fakeDocument = new EventTarget();
  const fakeWindow = new EventTarget();
  fakeDocument.visibilityState = "visible";
  const fakeNavigator = { onLine: true };
  for (const [key, value] of Object.entries({
    document: fakeDocument,
    window: fakeWindow,
    navigator: fakeNavigator,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    context.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  return {
    hide: (hidden) => {
      fakeDocument.visibilityState = hidden ? "hidden" : "visible";
      fakeDocument.dispatchEvent(new Event("visibilitychange"));
    },
    network: (online) => {
      fakeNavigator.onLine = online;
      fakeWindow.dispatchEvent(new Event(online ? "online" : "offline"));
    },
    advance: async (ms) => {
      context.mock.timers.tick(ms);
      await Promise.resolve();
    },
  };
}

test("polling serializes requests, pauses hidden and offline, resumes immediately and aborts on cleanup", async (context) => {
  const { hide, network, advance } = pollingEnvironment(context);
  const attempts = [];
  let complete;
  const stop = pollInbox({
    interval: inboxIntervals.messages,
    run: (signal) => {
      attempts.push(signal);
      return new Promise((resolve) => {
        complete = resolve;
        signal.addEventListener("abort", resolve, { once: true });
      });
    },
    onError: assert.fail,
    onStatus: () => {},
  });
  context.after(stop);
  assert.equal(attempts.length, 1);
  await advance(15_000);
  assert.equal(attempts.length, 1);
  complete();
  await advance(0);
  await advance(4_999);
  assert.equal(attempts.length, 1);
  await advance(1);
  assert.equal(attempts.length, 2);
  hide(true);
  assert.equal(attempts[1].aborted, true);
  await advance(30_000);
  assert.equal(attempts.length, 2);
  hide(false);
  assert.equal(attempts.length, 3);
  network(false);
  await advance(30_000);
  assert.equal(attempts.length, 3);
  network(true);
  assert.equal(attempts.length, 4);
  stop();
  assert.equal(attempts[3].aborted, true);
  await advance(60_000);
  assert.equal(attempts.length, 4);
});

test("polling respects Retry-After, restores normal cadence and stops on session expiry", async (context) => {
  const { hide, advance } = pollingEnvironment(context);
  let attempts = 0;
  const errors = [];
  const stop = pollInbox({
    interval: 5_000,
    run: async () => {
      attempts++;
      if (attempts === 1)
        throw new CrmRequestError(429, "Rate limited", 20_000);
      if (attempts === 2) throw new CrmRequestError(503, "Service unavailable");
      if (attempts === 4) throw new CrmRequestError(401, "Session expired");
    },
    onError: (error, retry) => errors.push([error.status, retry]),
    onStatus: () => {},
  });
  context.after(stop);
  await advance(0);
  hide(true);
  hide(false);
  await advance(19_999);
  assert.equal(attempts, 1);
  await advance(1);
  await advance(19_999);
  assert.equal(attempts, 2);
  await advance(1);
  assert.equal(attempts, 3);
  await advance(5_000);
  assert.equal(attempts, 4);
  hide(true);
  hide(false);
  await advance(60_000);
  assert.deepEqual(errors, [
    [429, true],
    [503, true],
    [401, false],
  ]);
  assert.equal(attempts, 4);
});

test("forbidden and inaccessible resources stop polling across visibility and connection changes", async (context) => {
  const { hide, network, advance } = pollingEnvironment(context);
  for (const status of [403, 404]) {
    let attempts = 0;
    const stop = pollInbox({
      interval: inboxIntervals.messages,
      run: async () => {
        attempts++;
        throw new CrmRequestError(status, "Access denied");
      },
      onError: (_error, retrying) => assert.equal(retrying, false),
      onStatus: () => {},
    });
    context.after(stop);
    await advance(0);
    hide(true);
    hide(false);
    network(false);
    network(true);
    await advance(60_000);
    assert.equal(attempts, 1);
  }
});

test("the authenticated CRM client redirects on expiry and ignores a stale aborted response", async (context) => {
  const fakeWindow = new EventTarget();
  let destination = "";
  let sessionEnded = false;
  fakeWindow.location = {
    replace: (url) => {
      destination = url;
    },
  };
  fakeWindow.addEventListener(WORKSPACE_SESSION_ENDED, () => {
    sessionEnded = true;
  });
  context.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 401 }),
  );
  const originalWindow = globalThis.window;
  globalThis.window = fakeWindow;
  try {
    const discarded = new AbortController();
    discarded.abort();
    await assert.rejects(
      crmRequest("/whatsapp/conversations", { signal: discarded.signal }),
      { name: "AbortError" },
    );
    assert.equal(destination, "");
    await assert.rejects(
      crmRequest("/whatsapp/conversations"),
      (error) => error instanceof CrmRequestError && error.status === 401,
    );
    assert.equal(destination, "/login");
    assert.equal(sessionEnded, true);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
