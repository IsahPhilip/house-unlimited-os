import { createServer } from "node:http";
import { defaultAccountPreferences } from "../src/lib/account.ts";
import { setTimeout as sleep } from "node:timers/promises";

const uuid = (suffix) =>
  `c519c001-1e95-4cc9-8b2d-${String(suffix).padStart(12, "0")}`;
export const fixtureIds = {
  alpha: uuid(1),
  beta: uuid(2),
  slow: uuid(3),
  leadA: uuid(11),
  leadB: uuid(12),
  read: uuid(21),
  image: uuid(22),
  older: uuid(23),
  review: uuid(31),
  reviewCreate: uuid(32),
};
const id = fixtureIds;
const timestamp = "2026-01-03T12:00:00.000Z";
const currentAssignee = { id: "agent", name: "Sample Agent" };
const leadA = {
  id: id.leadA,
  status: "qualified",
  source: "organic_whatsapp",
  propertyInterest: "Lekki duplex",
  assignedTo: currentAssignee,
};
const leadB = {
  id: id.leadB,
  status: "new",
  source: "unknown",
  propertyInterest: "Ikoyi apartment",
  assignedTo: null,
};
const alpha = {
  id: id.alpha,
  customerDisplayName: "Sample Customer",
  verifiedPhone: "+12025550150",
  senderIdentityType: "phone",
  latestMessagePreview: "Viewing enquiry",
  latestMessageAt: timestamp,
  unreadCount: 2,
  leads: [leadA, leadB],
};
const beta = {
  ...alpha,
  id: id.beta,
  customerDisplayName: "Second Customer",
  latestMessagePreview: "Second thread message",
  unreadCount: 0,
  leads: [leadB],
};
const slow = { ...alpha, id: id.slow, customerDisplayName: "Stale search row" };
const managerPermissions = [
  "leads:read:assigned",
  "leads:read:all",
  "leads:update:assigned",
  "leads:update:all",
  "leads:assign",
  "leads:create",
  "whatsapp:review",
];
const agentPermissions = [
  "leads:read:assigned",
  "leads:update:assigned",
  "leads:create",
];
const statuses = [
  "new",
  "contacted",
  "qualified",
  "nurturing",
  "unqualified",
  "converted",
  "lost",
];

export function createInboxFixture() {
  const state = {
    calls: [],
    marked: [],
    notes: [],
    assignments: [],
    resolved: new Set(),
    resolutions: [],
    noteFails: true,
    conversationDenied: false,
    expired: false,
    assignedTo: "agent",
    live: [],
    delayAlphaSync: false,
    replyRequests: [],
    outbound: [],
  };
  const endpoint = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const role = /(?:^|;\s*)inbox_fixture=(manager|agent|viewer)(?:;|$)/.exec(
        req.headers.cookie ?? "",
      )?.[1];
      const manager = role === "manager";
      const method = req.method;
      const path = url.pathname;
      const reply = (code, body) => {
        res.writeHead(code, {
          "content-type": "application/json",
          "cache-control": "private, no-store",
        });
        res.end(JSON.stringify(body));
      };
      const getBody = async () => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        return JSON.parse(Buffer.concat(chunks).toString());
      };
      const page = (items, total = items.length) => ({
        items,
        total,
        page: Number(url.searchParams.get("page") ?? 1),
        limit: 20,
      });
      const counts = () => ({
        unreadMessages: 2 + state.live.length - state.marked.length,
        unreadConversations: 1,
        assignedUnreadMessages: 2 - state.marked.length,
        assignedToMeUnreadMessages: manager ? 0 : 2 - state.marked.length,
      });
      const notFound = () => reply(404, { message: "Conversation not found" });
      if (!role || state.expired)
        return reply(401, { message: "Authentication required" });
      if (path === "/staff/me") {
        return reply(200, {
          id: role,
          name: manager ? "Sample Manager" : "Sample Agent",
          email: `${role}@example.test`,
          roles: [
            manager
              ? "sales_manager"
              : role === "agent"
                ? "sales_executive"
                : "viewer",
          ],
          permissions: manager
            ? managerPermissions
            : role === "agent"
              ? agentPermissions
              : [],
        });
      }
      if (path === "/staff/account/workspace") {
        return reply(200, {
          preferences: defaultAccountPreferences,
          fullName: manager ? "Sample Manager" : "Sample Agent",
          avatarVersion: null,
          companyName: "House Unlimited",
        });
      }
      if (path === "/staff/account") {
        return reply(200, {
          fullName: "Sample Manager",
          email: "manager@example.test",
          emailVerified: true,
          status: "active",
          phone: null,
          roles: ["sales_manager"],
          permissions: managerPermissions,
          createdAt: timestamp,
          lastLoginAt: timestamp,
          avatarVersion: null,
          employment: {
            employeeCode: "TEST-42",
            fullName: "Sample Manager",
            workEmail: "manager@example.test",
            jobTitle: "Portfolio Manager",
            department: "Sales Operations",
            hiredOn: "2024-03-12",
            status: "active",
          },
          activity: [
            { id: "test-activity", action: "signed_in", occurredAt: timestamp },
          ],
        });
      }
      if (path === "/staff/account/notifications") {
        return reply(200, { asOf: new Date().toISOString(), items: [] });
      }
      state.calls.push({
        method,
        path,
        query: Object.fromEntries(url.searchParams),
      });
      if (path.startsWith("/whatsapp") && role === "viewer")
        return reply(403, { message: "Insufficient permissions" });
      if (path === "/leads/dashboard")
        return reply(200, {
          scope: "assigned",
          asOf: timestamp,
          summary: {
            total: 2,
            active: 2,
            assigned: 2,
            unassigned: 0,
            receivedToday: 0,
            overdue: 0,
            dueToday: 0,
          },
          byStatus: Object.fromEntries(
            statuses.map((status) => [status, Number(status === "qualified")]),
          ),
          followUps: [],
          management: null,
        });
      if (path === "/leads/stats")
        return reply(200, {
          total: 0,
          byStatus: Object.fromEntries(statuses.map((status) => [status, 0])),
        });
      if (path === "/leads") return reply(200, page([]));
      if (path === "/leads/assignees")
        return manager
          ? reply(200, [
              currentAssignee,
              { id: "agent-2", name: "Second Agent" },
            ])
          : reply(403, { message: "Insufficient permissions" });
      if (/^\/leads\/[^/]+\/activities$/.test(path))
        return reply(200, page([]));
      if (path === `/leads/${id.leadA}/assign` && method === "PATCH") {
        const { assignedTo } = await getBody();
        state.assignments.push(assignedTo);
        state.assignedTo = assignedTo;
        return reply(200, { id: id.leadA, assignedTo });
      }
      if (path === `/leads/${id.leadA}` || path === `/leads/${id.leadB}`) {
        const lead = path.endsWith(id.leadA) ? leadA : leadB;
        return reply(200, {
          lead: {
            ...lead,
            contactId: uuid(50),
            channel: "whatsapp",
            priority: "normal",
            propertyType: "house",
            preferredLocation: "Lekki Phase 1",
            budgetMinNgn: "45000000",
            budgetMaxNgn: "55000000",
            nextFollowUpAt: timestamp,
            createdAt: timestamp,
            updatedAt: timestamp,
            assignedTo: state.assignedTo,
          },
          contact: {
            id: uuid(50),
            fullName: alpha.customerDisplayName,
            phoneE164: alpha.verifiedPhone,
            email: null,
          },
          assigneeName:
            state.assignedTo === "agent-2" ? "Second Agent" : "Sample Agent",
        });
      }
      if (path === "/whatsapp/conversations/unread-count") {
        const since = url.searchParams.get("since");
        return reply(200, {
          ...counts(),
          notifications: {
            asOf: new Date().toISOString(),
            items: since
              ? state.live
                  .filter((item) => item.receivedAt >= since)
                  .map((item) => ({
                    id: item.id,
                    receivedAt: item.receivedAt,
                    conversationId: id.alpha,
                  }))
              : [],
          },
        });
      }
      if (path === "/whatsapp/conversations") {
        const search = url.searchParams.get("q");
        if (search === "slow") {
          await sleep(1400);
          return reply(200, page([slow]));
        }
        if (search === "nothing") return reply(200, page([]));
        if (state.conversationDenied) return reply(200, page([beta]));
        return reply(
          200,
          url.searchParams.get("page") === "2"
            ? page([beta], 21)
            : page(
                [
                  {
                    ...alpha,
                    unreadCount: counts().unreadMessages,
                    latestMessagePreview:
                      state.live.at(-1)?.content ?? alpha.latestMessagePreview,
                  },
                  ...(search ? [] : [beta]),
                ],
                search ? 1 : 21,
              ),
        );
      }
      const route =
        /^\/whatsapp\/conversations\/([^/]+)(?:\/(messages(?:\/sync)?|read|notes|messaging-eligibility))?$/.exec(
          path,
        );
      if (route) {
        const [, conversationId, action] = route;
        if (conversationId === id.alpha && state.conversationDenied)
          return notFound();
        const item = conversationId === id.alpha ? alpha : beta;
        if (!action) {
          const lead = {
            ...leadA,
            assignedTo:
              state.assignedTo === "agent-2"
                ? { id: "agent-2", name: "Second Agent" }
                : leadA.assignedTo,
          };
          return reply(200, {
            ...item,
            unreadCount: counts().unreadMessages,
            leads: [lead, leadB],
            senderUsername: null,
            contact: {
              id: uuid(50),
              name: item.customerDisplayName,
              verifiedPhone: item.verifiedPhone,
            },
          });
        }
        if (action === "messaging-eligibility") {
          return reply(200, {
            eligible: true,
            mode: "mock",
            reason: null,
            windowExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          });
        }
        if (action === "messages" && method === "POST") {
          const input = await getBody();
          state.replyRequests.push(input);
          await sleep(350);
          if (state.replyRequests.length === 1)
            return reply(500, { message: "Fixture reply failure" });
          const receivedAt = new Date().toISOString();
          const message = {
            id: uuid(190),
            conversationId,
            messageType: "text",
            content: input.text,
            receivedAt,
            providerTimestamp: receivedAt,
            leadId: input.leadId,
            read: true,
            readAt: null,
            media: null,
            direction: "outbound",
            origin: "manual",
            mode: "mock",
            deliveryStatus: "queued",
          };
          state.outbound.push(message);
          return reply(202, { id: message.id, mode: "mock", status: "queued" });
        }
        if (action === "messages" || action === "messages/sync") {
          const itemId = conversationId === id.alpha ? id.read : uuid(24);
          const message = (messageId, content, messageType = "text") => ({
            id: messageId,
            messageType,
            content,
            receivedAt: timestamp,
            providerTimestamp:
              messageId === id.older ? "2026-01-03T10:00:00.000Z" : timestamp,
            leadId: id.leadA,
            read: state.marked.includes(messageId) || messageId === id.older,
            readAt:
              state.marked.includes(messageId) || messageId === id.older
                ? timestamp
                : null,
            media: messageType === "image" ? { type: "image" } : null,
          });
          const latest = [
            message(
              itemId,
              conversationId === id.alpha
                ? "<img src=fixture-untrusted> Viewing enquiry"
                : "Second thread message",
            ),
            message(id.image, null, "image"),
          ];
          const live = conversationId === id.alpha ? state.live : [];
          const itemAt = live.map(
            ({ id, content, receivedAt, providerTimestamp }) => ({
              ...message(id, content),
              receivedAt,
              providerTimestamp,
            }),
          );
          itemAt.push(
            ...state.outbound.filter(
              (message) => message.conversationId === conversationId,
            ),
          );
          if (action === "messages/sync") {
            if (state.delayAlphaSync && conversationId === id.alpha)
              await sleep(1800);
            const cursor = Number(url.searchParams.get("cursor") ?? 0);
            const knownIds = new Set(
              url.searchParams.get("known")?.split(",") ?? [],
            );
            const next = Math.min(cursor + 1, itemAt.length);
            const validateOnly =
              url.searchParams.get("validateOnly") === "true";
            return reply(200, {
              items: validateOnly ? [] : itemAt.slice(cursor, next),
              cursor: String(next),
              hasMore: !validateOnly && next < itemAt.length,
              known: [
                ...latest,
                message(id.older, "Earlier appointment"),
                ...itemAt,
              ]
                .filter(({ id }) => knownIds.has(id))
                .map(({ id, leadId, readAt }) => ({ id, leadId, readAt })),
            });
          }
          return reply(
            200,
            url.searchParams.has("cursor")
              ? {
                  items: [message(id.older, "Earlier appointment")],
                  nextCursor: null,
                }
              : {
                  items: [...latest, ...itemAt],
                  nextCursor: "older-fixture",
                  syncCursor: String(itemAt.length),
                },
          );
        }
        if (action === "read" && method === "PATCH") {
          const { messageIds } = await getBody();
          state.marked = [...new Set([...state.marked, ...messageIds])];
          return reply(200, {
            conversationId,
            unreadCount: counts().unreadMessages,
            totals: counts(),
          });
        }
        if (action === "notes") {
          if (method === "GET") return reply(200, page(state.notes));
          if (state.noteFails) {
            state.noteFails = false;
            return reply(500, { message: "Fixture note failure" });
          }
          const note = {
            ...(await getBody()),
            id: uuid(61),
            conversationId,
            createdAt: timestamp,
            author: { id: role, name: "Sample Manager" },
          };
          state.notes.push(note);
          return reply(201, note);
        }
      }
      if (path.startsWith("/whatsapp/review")) {
        if (!manager)
          return reply(403, { message: "Insufficient permissions" });
        const review = {
          id: id.review,
          conversationId: id.alpha,
          senderIdentityType: "phone",
          senderName: "Review Customer",
          verifiedPhone: alpha.verifiedPhone,
          messageType: "text",
          content: "Help with a property",
          media: null,
          reviewReason: "ambiguous_active_lead",
          receivedAt: timestamp,
          potentialLeads: [leadA],
        };
        const reviews = [
          review,
          {
            ...review,
            id: id.reviewCreate,
            senderName: "New Review Customer",
            potentialLeads: [],
          },
        ];
        if (path === "/whatsapp/review")
          return reply(
            200,
            page(reviews.filter(({ id }) => !state.resolved.has(id))),
          );
        const selected = reviews.find((item) => item.id === path.split("/")[3]);
        if (!selected || state.resolved.has(selected.id))
          return reply(404, { message: "Review message not found" });
        if (path.endsWith("/resolve")) {
          const resolution = await getBody();
          state.resolutions.push(resolution);
          state.resolved.add(selected.id);
          const lead =
            resolution.action === "link"
              ? leadA
              : {
                  ...leadB,
                  propertyInterest: resolution.lead.propertyInterest ?? null,
                };
          return reply(200, {
            message: {
              id: selected.id,
              conversationId: id.alpha,
              leadId: lead.id,
              processingStatus: "processed",
              reviewedAt: timestamp,
              reviewedBy: role,
              originalReviewReason: selected.reviewReason,
            },
            lead,
          });
        }
        return reply(200, selected);
      }
      return notFound();
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  return { endpoint, state };
}
