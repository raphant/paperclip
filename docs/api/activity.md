---
title: Activity
summary: Activity log queries
---

Query the audit trail of all mutations across the company.

## List Activity

```
GET /api/companies/{companyId}/activity
```

Query parameters:

| Param | Description |
|-------|-------------|
| `agentId` | Filter by actor agent. Must be a UUID; an empty value applies no filter. A malformed value returns `400` with validation details. |
| `entityType` | Filter by entity type (`issue`, `agent`, `approval`) |
| `entityId` | Filter by specific entity |
| `since` | Only rows created at or after this time. An ISO 8601 time with a zone, such as `2026-12-01T06:00:00Z` or `2026-12-01T00:00:00-06:00`. A bad value (or a date with no time) returns `400` with the reason. |
| `actions` | Only rows with one of these actions, as a comma list such as `issue.updated,issue.thread_interaction_answered`, or the param repeated (`actions=a&actions=b`); both forms add up to one list. At most 10 names in all; more returns `400`. |
| `limit` | Rows to return, newest first. Default `100`, at most `500`. |

The filters combine: `since` and `actions` together return rows at or after `since` with one of the actions. With neither, the list is as before: newest first, cut at `limit`. When the answer has exactly `limit` rows, older matching rows may exist; ask again with a later `since` or a narrower `actions` to see them.

## Activity Record

Each entry includes:

| Field | Description |
|-------|-------------|
| `actor` | Agent or user who performed the action |
| `action` | What was done (created, updated, commented, etc.) |
| `entityType` | What type of entity was affected |
| `entityId` | ID of the affected entity |
| `details` | Specifics of the change |
| `createdAt` | When the action occurred |

## What Gets Logged

All mutations are recorded:

- Issue creation, updates, status transitions, assignments
- Agent creation, configuration changes, pausing, resuming, termination
- Approval creation, approval/rejection decisions
- Comment creation
- Budget changes
- Company configuration changes

The activity log is append-only and immutable.
