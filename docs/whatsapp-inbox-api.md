# WhatsApp inbox API

For controlled replies, message delivery status, and opt-out operations, see the [Phase 7E.1 outbound guide](whatsapp-outbound.md).

The inbox uses the existing Better Auth staff session. Send the session cookie on every request. Mutations also require an `Origin` accepted by the existing access guard. The inbox and review APIs return `Cache-Control: private, no-store`.

Inbox reads and personal receipts require `leads:read:assigned` or `leads:read:all`. The current CRM assignment is authoritative. A representative can read only messages linked to their own non-archived leads, even when several leads share one conversation. Unlinked messages and messages awaiting review are visible in the inbox only with `whatsapp:review`. Dismissed messages are excluded. All previews, matches, counts, and lead summaries derive from the visible messages.

## Conversations

| Method and route | Inputs and result |
| --- | --- |
| `GET /whatsapp/conversations` | Returns `{ items, total, page, limit }` with the latest visible preview and timestamp, authorized sender and lead information, and personal unread count. |
| `GET /whatsapp/conversations/:id` | Returns one conversation with the same fields, plus `senderUsername` and `contact` when the visible leads agree on one contact. |
| `GET /whatsapp/conversations/:id/messages` | Takes optional `cursor` and `limit` (default 30, maximum 100). Returns `{ items, nextCursor }` plus `syncCursor` on the first page. |
| `GET /whatsapp/conversations/:id/messages/sync` | Takes optional `cursor`, `limit`, `known`, and `validateOnly`. Returns `{ items, cursor, hasMore, known }`. |
| `PATCH /whatsapp/conversations/:id/read` | Takes `{ messageIds: string[] }` with 1–100 UUIDs. Returns `{ conversationId, unreadCount, totals }`. |
| `GET /whatsapp/conversations/unread-count` | Returns the same count object as `totals` in the read response. Supports an optional notification snapshot. |
| `GET /whatsapp/conversations/:id/notes` | Takes `page` and `limit` (default 20, maximum 100). Returns `{ items, total, page, limit }`. |
| `POST /whatsapp/conversations/:id/notes` | Takes `{ leadId, content }` and returns the created note with HTTP 201. |

Conversation lists are ordered by latest visible provider timestamp descending and then by conversation UUID descending. Page numbering starts at 1. The default limit is 20 and the maximum is 100. As messages arrive, conversation positions can change between page requests.

| List query | Behavior |
| --- | --- |
| `q` | Up to 100 characters. Literal, case-insensitive search over visible message content, sender name and username, verified phone, and authorized contact name or property interest. |
| `page`, `limit` | Positive integers with the bounds above. |
| `unreadOnly=true` | Requires an unread visible message for the caller. |
| `assignedToMe=true` | Requires a visible message linked to a lead assigned to the caller. |
| `unassigned=true` | Requires a visible unlinked message or a message linked to an unassigned lead. Requires `whatsapp:review`. |
| `needsReview=true\|false` | Filters on whether any visible message awaits review. Requires `whatsapp:review`. |
| `leadStatus` | An existing CRM lead status, such as `qualified`. |
| `assignedTo` | An existing staff ID. Requires `leads:read:all`. Use only one assignment filter per request. |

For example, an assigned representative can request `GET /whatsapp/conversations?assignedToMe=true&unreadOnly=true`.

```json
{
  "items": [{
    "id": "a20bfbf0-8d03-4be6-8a5e-3b1b5084edb7",
    "customerDisplayName": "Sample customer",
    "verifiedPhone": "+12025550150",
    "senderIdentityType": "phone",
    "latestMessagePreview": "Is the property available?",
    "latestMessageAt": "2026-01-01T12:00:00.000Z",
    "unreadCount": 1,
    "leads": [{
      "id": "db91abff-3761-4aad-8cb1-af82e618a1e4",
      "status": "qualified",
      "source": "organic_whatsapp",
      "propertyInterest": "Lekki apartment",
      "assignedTo": { "id": "staff-fixture", "name": "Sample representative" }
    }]
  }],
  "total": 1,
  "page": 1,
  "limit": 20
}
```

Message history starts with the newest visible messages. Each returned page is in chronological order. Request older history with the opaque `nextCursor` from the previous page. The cursor uses provider timestamp, received timestamp, and message UUID, including PostgreSQL timestamp precision. A `null` cursor means the page reached the oldest available message.

An item contains `id`, `messageType`, `content`, `receivedAt`, `providerTimestamp`, `leadId`, `read`, `readAt`, and `media`. The media field is either `null` or `{ "type": "image" }` for a message with stored media, with its actual message type. `processingStatus` and the conversation-level `needsReview` field are included for reviewers. Payloads use internal IDs and omit provider IDs and download URLs.

### Incremental history and notifications

Use the first history page’s `syncCursor` to start incremental sync. Omit the query cursor when the first page returns `null`. Pass the returned `cursor` to the next sync request and continue while `hasMore` is true. The sync cursor is specific to the conversation and advances by tracked inbox changes so delayed provider messages still arrive through the feed. Merge items by internal ID. Sort the merged history by `cursorProvider`, `cursorReceived`, and `id` to retain full database timestamp precision. Keep `nextCursor` for older history requests.

`known` accepts up to 100 comma-separated message UUIDs already held by the client. The server returns current `id`, `leadId`, `readAt`, and reviewer-only `processingStatus` for the supplied IDs it can still disclose. Remove a checked ID if it is absent from `known`. `validateOnly=true` checks another batch without reading a change page. A fully inaccessible conversation returns `404`.

For notification polling, send `notifications=true` to the unread-count endpoint. The first request omits `since` and receives an empty item list with the server’s `notifications.asOf` timestamp. Subsequent requests may send `since` as an ISO UTC timestamp. The response includes up to 50 recent unread observations from the same authorized scope as the badge. Items contain only `id`, `conversationId`, and `receivedAt`. The browser deduplicates by ID, groups bursts, and suppresses the toast while the relevant timeline is open at its latest messages.

Posting a receipt for a visible message affects only the authenticated staff member. Repeated receipts preserve the original read timestamp. A request containing a hidden, missing, or unrelated ID fails as a whole. The return values count only visible unread messages. `assignedUnreadMessages` counts messages on any visible assigned lead. `assignedToMeUnreadMessages` is scoped to the caller. Reviewers also receive `unassignedUnreadMessages` and `reviewUnreadMessages`, which can overlap.

```json
{
  "conversationId": "a20bfbf0-8d03-4be6-8a5e-3b1b5084edb7",
  "unreadCount": 0,
  "totals": {
    "unreadMessages": 0,
    "unreadConversations": 0,
    "assignedUnreadMessages": 0,
    "assignedToMeUnreadMessages": 0
  }
}
```

Conversation notes use existing CRM note activities. The requested lead must have a visible message in the conversation and the caller must be able to update that lead. Content accepts 1–4,000 trimmed characters. The API returns `id`, `conversationId`, `leadId`, `content`, `createdAt`, and `author: { id, name }` (or `null` if the staff record was removed). General CRM notes and notes tagged to other conversations do not appear in this list.

## Review

Review endpoints require `whatsapp:review`, `leads:read:all`, and `leads:update:all`. Creation also requires `leads:create`.

| Method and route | Inputs and result |
| --- | --- |
| `GET /whatsapp/review` | Takes `page`, `limit` (default 20, maximum 100), and optional exact `reason` up to 100 characters. Returns `{ items, total, page, limit }`. |
| `GET /whatsapp/review/:id` | Returns one pending review item. |
| `POST /whatsapp/review/:id/resolve` | Accepts one of the request bodies below. Returns `{ message, lead }` with HTTP 200. |

Review items contain `id`, `conversationId`, `senderIdentityType`, `senderName`, `verifiedPhone`, `messageType`, `content`, `media`, `reviewReason`, `receivedAt`, and `potentialLeads`. Matches are limited to the 10 newest authorized, non-archived leads for a verified contact. Display names and usernames are never used as evidence.

Link an existing lead with a matching verified contact:

```json
{ "action": "link", "leadId": "db91abff-3761-4aad-8cb1-af82e618a1e4", "note": "Verified the sender and property interest." }
```

Create a new, unassigned lead using the verified sender's phone and the existing CRM lead field validators:

```json
{ "action": "create_lead", "lead": { "propertyInterest": "Lekki apartment" }, "note": "Verified the sender and confirmed this is a new enquiry." }
```

The optional `lead` object accepts CRM fields such as `propertyType`, `propertyInterest`, `preferredLocation`, `priority`, budget bounds, `nextFollowUpAt`, and `campaignName`. The server determines the contact, source, and WhatsApp channel. The note accepts 1–4,000 trimmed characters. BSUID-only and unresolved identities remain in review until there is a trusted way to verify a CRM contact.

```json
{
  "message": {
    "id": "3d837bc0-db34-4f20-8dfb-d2c63a033990",
    "conversationId": "a20bfbf0-8d03-4be6-8a5e-3b1b5084edb7",
    "leadId": "db91abff-3761-4aad-8cb1-af82e618a1e4",
    "processingStatus": "processed",
    "reviewedAt": "2026-01-01T12:05:00.000Z",
    "reviewedBy": "manager-fixture",
    "originalReviewReason": "ambiguous_active_lead"
  },
  "lead": {
    "id": "db91abff-3761-4aad-8cb1-af82e618a1e4",
    "status": "qualified",
    "propertyInterest": "Lekki apartment",
    "assignedTo": "staff-fixture"
  }
}
```

The reviewer, original review reason, resolution action, note, and timestamp are stored in the linked CRM WhatsApp activity. Its review audit is visible through CRM activity history to reviewers. The compatibility endpoint `/whatsapp-review` retains its existing retry, dismiss, and link actions. Its link action uses the same verified resolution rules and records a standard audit note.

## Errors

- `400` means the UUID, cursor, query, or request body is invalid.
- `401` means a staff session is required.
- `403` means a permission check or the existing origin check failed.
- `404` means the requested resource or batch is unavailable. Inaccessible conversations and messages have the same response as missing ones.
- `409` means the message was already resolved or its verified identity, lead association, or conversation does not match the requested resolution.
- `500` means an unexpected failure. Review changes roll back together, and database diagnostics are not included in the response.

## Synchronization and verification

Migration `0007_whatsapp_inbox_sync` adds the change watermark, a trigger that advances it when a message is attached or its lead or processing status changes, and two partial indexes for incremental history and notifications. Rows present before migration remain in regular message history. Apply the migration with the intended database configured before using the new API.

| Resource | Nominal interval |
| --- | ---: |
| Open message timeline | 5 seconds |
| Conversation list | 10 seconds |
| Sidebar and inbox unread totals | 15 seconds |
| Selected conversation and visible CRM details | 15 seconds |
| Open internal notes | 15 seconds |
| Open review queue and selected review item | 20 seconds |

The browser spreads polling times with jitter, waits for each request to finish, and pauses while hidden or offline. It refreshes on return and retries temporary failures with exponential backoff and any server-provided `Retry-After` delay. The sync view keeps already loaded message pages during ordinary updates. Changes to which leads are visible reload message history from the authorized scope. The toast is an in-app summary of recently observed unread messages and caps each notification poll at 50 observations. The message timeline continues to catch up across pages.

Use a loopback PostgreSQL instance with database creation permissions for integration tests. Set `TEST_DATABASE_URL` in the current shell, then run these commands from the repository root with Chromium installed.

```sh
npm run test:e2e
npm test --workspace house-unlimited-crm
npm run test:browser --workspace house-unlimited-crm
```

The API and the full browser workflow create disposable databases and apply the checked-in migrations. The browser workflow signs a synthetic webhook locally and verifies the CRM link, polling, personal receipts, notes, and lead assignment with separate staff sessions.

### Manual verification with the Meta test number

1. In the development or test environment configured for your Meta test number, apply migration `0007_whatsapp_inbox_sync` and start the API and web app. Open the inbox as a sales manager and a sales representative in separate browser profiles.
2. Leave the manager inbox open without selecting a conversation. From an approved test sender, send one message manually to the Meta test number. Verify the inbox row, unread badge, and a single notification appear automatically. Once the processor runs, open the thread and confirm its CRM contact and lead are linked.
3. Send another test message manually while the manager is at the bottom of the thread. Verify the timeline updates and follows it. Repeat while scrolled back and use **New messages · Jump to latest** to confirm the viewport stays in place until requested.
4. Select one unread message and choose **Mark selected as read**. Confirm the manager’s unread count updates and the other message remains unread. Add an internal note, then assign the lead to the representative.
5. In the representative’s open inbox, verify the conversation appears automatically, their own unread state is intact, and the note is visible. Open the thread and reassign the lead from the manager session. Confirm the representative returns to the inbox and loses access to the thread and notes.
6. Use a second authorized manager to add a note while the first types a draft. Confirm the new note appears and the draft stays intact. With a test item pending in the open review queue, resolve it in the second session and confirm it disappears in the first session.
7. Hide the tab or take the browser offline, then return or reconnect. Confirm the visible inbox catches up. Sign out and verify the workspace, unread badge, and notifications are cleared.
