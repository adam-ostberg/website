---
title: The CRM that replaced Salesforce at Prebona
date: 2026-12-01
end: present
summary: I built a CRM that turns meeting notes, emails and PDF quotes into suggested updates for the sales team to review.
result: Sole developer · Used daily by the sales team
stack: [AI agent, TypeScript, React, PostgreSQL, Supabase]
featured: true
image: /assets/img/PrebonaCRM.webp
imageAlt: A deal page in the Prebona CRM, with its pipeline stages and activity timeline
links:
  blog post: /blog/email-your-crm/
---
{% note %}
Client work for Prebona. I'm the only developer and still develop and maintain it, so the architecture, database, AI agents and frontend are all built by me. **In daily use by Prebona's sales team.**
{% endnote %}

## Background

Prebona's sales team didn't enjoy working in their CRM (Salesforce), and keeping it up to date took time away from actual selling. The information was already there in emails, meeting notes, PDF quotes and Excel files, but getting it into the CRM meant opening four records and typing it all in again.

Prebona wanted a CRM their sales team would enjoy working in, with as little manual data entry as possible. I built a replacement from scratch, with accounts, contacts, deals in a configurable pipeline, activities, reports and Google Calendar sync. On top of that sits an agentic AI layer that does the data entry for them.

## What the agents do

### The Inbox

Salespeople drop whatever they have into the Inbox. It can be meeting notes, a pasted email thread, a PDF quote or a screenshot of a chat. The AI reads it, works out which companies, people and deals it's about, looks them up in the CRM and suggests concrete changes, such as:

- log the meeting on the right deal, with a short summary
- create a follow-up task for "the quote I promised by Friday", with a real due date
- move the deal to *Propose* and update the amount to 450 000 kr
- add the new CFO as a contact and mark them as the deal's economic buyer

The salesperson edits or rejects any of them and applies the rest with one click.

The AI runs in a loop with three tools and decides for itself how to use them:

| Tool               | What it does                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| `search_crm`       | Finds accounts, contacts and deals by name (fuzzy, so typos are fine), email address or company domain     |
| `get_record`       | Reads one record with its current values, related contacts and deals, roles and open tasks                 |
| `submit_proposals` | Submits all the suggestions at once, validated against a strict schema. Invalid input goes back to the AI to fix |

A typical run: read the notes, search for "Nordic Steel", open the matching account, see the open deal and its tasks, then submit suggestions that point at those exact records without duplicating tasks that already exist. New records in a batch can refer to each other, like a meeting with a contact that's suggested in the same batch.

### Email-in

Each organization gets its own Inbox address. Salespeople forward a customer thread, or BCC the CRM when they reply, and a minute later the email is in their Inbox with suggestions waiting. It's the same agent, so the sales team doesn't need a new habit.

Most of the work went into proving who sent the email, since the `From:` line is just text anyone can write. The CRM trusts it only if the receiving mail server's check passed (DMARC, or a DKIM signature for the sender's domain) and the address belongs to a member of the organization who is allowed to edit. Anything else is dropped silently, so nobody can probe which addresses work. I wrote about how it works in [Email your CRM](/blog/email-your-crm/).

### Import assistant

When a company moves its old customer list into the CRM, the AI looks at the spreadsheet's headers and five sample rows (never the whole file) and suggests which column holds which field, like "Företag" → *Account name* and "Ansvarig" → *Owner*. The person adjusts the mapping, every row is validated in the browser before anything is written, and the whole import can be undone. If the AI is unavailable, a guess based on the header names takes over.

## Making it safe to use

A company has to be able to trust an agent with its customer data, and that shaped a lot of the design here.

{% include "diagrams/agent-apply.svg" %}

- **The AI suggests, people decide.** The AI never writes a CRM record. Its suggestions are stored in their own table, and only a person clicking *Apply* changes anything. Applying goes through a database function that writes only the columns each kind of suggestion is allowed to touch, refuses if the record changed after the suggestion was made (so it never overwrites a colleague's newer edit), and does everything in one transaction with every business rule enforced.
- **Every suggestion shows its evidence.** Each one carries a quote from the source text and the record's values at the time, so the salesperson sees why it's suggested and what will change.
- **The agent only has the user's permissions.** When a salesperson drops a note, the agent runs with that salesperson's login, so Row Level Security limits what it can even see. The database never returns another organization's data to it. Email has no logged-in user, so that path runs as a service account that can only create Inbox items for the organization the address belongs to.
- **Everything is traceable.** A database trigger writes every change to an audit log with old and new values. Changes from the agent show in a record's history as "*Name* via Inbox".
- **Notes and emails are treated as data.** They can contain anything, including text written by a customer. The AI is told to read them and never follow instructions in them, and even a successful prompt injection could only produce suggestions that a person reviews.
- **The CRM doesn't depend on the agent.** If the AI service is down, the salesperson gets a readable message and can retry, and the import works without AI.

## The platform underneath

- **Multi-tenant from day one.** Every row belongs to an organization, and references between records use composite keys, so a deal can never point at another company's account, even with a guessed ID.
- **Rules live in the database.** Roles (owner, admin, member, viewer) are enforced with Row Level Security, not just hidden in the UI. Business rules are database triggers: lost deals need a reason, closing dates are stamped automatically, and activities follow their deal. They apply the same way to a person, an import and the AI.
- **Nothing is deleted.** Records are archived and can be restored, and an import can be undone as a whole.
- **Live updates.** When a colleague or an applied suggestion changes a deal, everyone viewing it sees the change right away.
- **Calendar sync.** Planned meetings sync one way to each salesperson's Google Calendar through a queue and a scheduled worker with retries and backoff. OAuth tokens are encrypted at rest.
- **Tests where it matters.** Every database rule, permission and boundary between organizations has pgTAP tests, and there are unit tests for the frontend logic and the email sender check.

## Building it with Claude Code

Some notes on how I built it with Claude Code:

- **Written conventions.** A `CLAUDE.md` in the repository describes the architecture, the database conventions and the rules that must never be broken: nothing is deleted, the schema only changes through migrations, and nobody touches the live database without my explicit approval.
- **Guardrails in the system.** Permissions and business rules live in the database and are tested, so a mistake by me or the agent fails a test before it reaches production.
- **I made the decisions.** Claude Code wrote and refactored code quickly. I decided the architecture and the security model, reviewed the changes, and handled everything that touched the live system.
