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
  conversationListPath,
  historyPath,
  messageReadIds,
  prependMessages,
} from "../src/lib/whatsapp-inbox.ts";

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

test("older history keeps chronological pages and receipts include only explicitly selected unread IDs", () => {
  const first = { id: "first", read: true };
  const second = { id: "second", read: false };
  const third = { id: "third", read: false };
  const messages = prependMessages([first, second], [second, third]);
  assert.deepEqual(messages, [first, second, third]);
  assert.deepEqual(
    messageReadIds(new Set(["third", "first", "not-loaded"]), messages),
    ["third"],
  );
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
