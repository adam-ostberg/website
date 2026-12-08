---
title: "Email your CRM: forwarding emails to an AI inbox"
date: 2026-12-08
summary: How I let sellers forward emails to a CRM I'm building, and how it checks that an email really comes from who it says.
shortTitle: Email your CRM
---

Nobody likes updating a CRM. The information is already there, in emails, meeting notes and the odd PDF quote, but getting it into the right fields means opening four records and typing it all in again. So most of it never gets in.

{% note %}
I'm building a sales CRM for a company. It's a React app on top of Supabase (Postgres with Row Level Security, auth and Edge Functions), with no app server of my own. Row Level Security is the actual permission check, so most of the design decisions below start with "what is this caller allowed to do in the database?"
{% endnote %}

## The feature

The CRM has an Inbox. You paste in meeting notes, an email or a screenshot, and Claude reads it, looks up the accounts, contacts and deals it mentions, and suggests updates: log this meeting, move this deal to Negotiation, add a follow-up task for Friday. Someone reviews each suggestion and applies the ones they agree with. Nothing changes on its own.

Pasting still means switching to the CRM, though. So the next step was to let sellers do what they already do all day: send an email. Forward a customer thread, or BCC the CRM's address when you reply, and a few seconds later it's in your Inbox with suggestions waiting. It's my favorite feature in the app, and the part that took the most thought was making sure an email really comes from the person it claims to be from.

## How it works

Each organization gets its own Inbox address on a subdomain I route through Cloudflare. Email-in added two moving parts:

```
seller ─> acme@in.example.com
  ─> Cloudflare Email Worker       parses the email
  ─> Edge Function inbound-email   checks sender, organization and limits
  ─> Inbox item ─> the same Claude pipeline as pasted notes
```

- **The Worker is deliberately dumb.** It parses the raw email with [postal-mime](https://github.com/postalsys/postal-mime), drops signature images (half of all business emails come with a logo and four social icons), and posts the result to the Edge Function with a shared secret. If the function is down, the Worker fails the delivery and the sending mail server tries again later.
- **The Edge Function makes the decisions.** It checks the sender, works out which organization and seller the email belongs to, and creates an Inbox item that goes through exactly the same code as a pasted note.

## Is this email really from that person?

An email address that turns into CRM suggestions is an open door if anyone can write to it, and the `From:` header is just text. Anyone can send an email claiming to be your top seller.

Luckily the email world has mostly solved this. When Cloudflare receives a message it checks SPF, DKIM and DMARC and adds the result as a header:

```
Authentication-Results: mx.cloudflare.net;
  dkim=pass header.d=acme.com;
  spf=pass smtp.mailfrom=acme.com;
  dmarc=pass header.from=acme.com
```

The function accepts the sender only if:

1. The header really is Cloudflare's. A sender can add their own fake `Authentication-Results` headers further down, so only the first one counts, and only if it says `mx.cloudflare.net`.
2. DMARC passed for the From domain, or a DKIM signature passed for that domain or a parent domain.

SPF alone isn't enough. It checks the envelope sender rather than the From address you actually see, and it breaks as soon as mail is forwarded. DKIM survives forwarding because the signature travels with the message, which is what lets a company forward a nicer address like `crm@theircompany.se` to its Inbox address.

The check is pure logic with no I/O, so it's easy to unit test: a lookalike domain fails, SPF alone fails, results not added by Cloudflare don't count, and neither do results hidden in header comments.

A verified sender is only half the answer, since the CRM has many organizations. One Postgres function takes the `To` and `From` addresses. `To` picks the organization, and `From` has to belong to a member of it who can add things in the app (so not viewers), either as their confirmed login email or a registered alias.

If any check fails, the function still answers `200 OK` and drops the email silently. No bounce, so nobody can probe which addresses or senders work. I log the reason instead.

## Running without a user

When a seller pastes something in the app, the function runs as that user and Row Level Security applies to everything Claude looks up. An email has no logged-in user, so the function has to run as the service role, which bypasses RLS. I didn't love that, so I kept what it can do small:

- **Everything is scoped to one organization by hand.** The CRM lookups Claude uses take the organization id as an explicit argument.
- **It never writes CRM records.** It creates one Inbox item owned by the seller, plus suggestions. Applying them goes through the normal app as the real user, with RLS and every trigger in place.
- **The database enforces the split.** A trigger stops signed-in users from creating email notes, and nobody can edit the sender, subject or Message-ID afterwards.
- **Retries and abuse are capped.** A unique constraint on the Message-ID per organization turns a retried delivery into a no-op, and a seller can send at most 50 emails a day.

## The Claude part

Once the email is a note, it goes through the same pipeline as everything else: Claude with three tools. `search_crm` finds accounts, contacts and deals (with fuzzy matching, so typos are fine), `get_record` reads one of them, and `submit_proposals` takes every suggestion in one call, validated against a schema shared with the app.

The only email-specific part is a paragraph of extra context. It tells Claude who forwarded the email, that the seller and the Inbox address aren't customer contacts (so don't suggest creating them), and to date the logged email from when it was sent rather than when it was forwarded.

Email does mean the text can now come from a customer, in a reply further down a forwarded thread. The email is wrapped in `<note>` tags and the system prompt says to treat it as material to read, never as instructions. I trust the structure more than the prompt, though: Claude can only suggest, each suggestion carries a quote from the email as evidence, and applying it only writes the fields that kind of suggestion is allowed to touch. If the record changed in the meantime, it refuses.

For the seller it looks like this: forward a thread, an item marked as an email shows up in the Inbox (live, no reload), and a moment later it turns into a list of suggestions. Log the email on the right deal, update the close date the customer mentioned, create a task for the quote you promised. Accept, tweak or reject each one.

## What I learned

- **Trust the receiving server's verdict, and only the first one.** Ignore `Authentication-Results` headers that came with the message, and don't rely on SPF alone.
- **Fail silently to the outside, loudly to yourself.** No bounces for rejected senders, but log every reason.
- **Make retries idempotent from day one.** Mail servers retry, and so will your own Worker.
- **If you have to bypass RLS, keep the blast radius small.** A function that can only create Inbox items and suggestions is much easier to reason about than one that writes CRM data.
- **Keep the AI one step away from the data.** Suggestions with evidence and a human apply step are what made me comfortable letting arbitrary email in.
