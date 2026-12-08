---
title: "Email your CRM: forwarding emails to an AI inbox"
date: 2026-12-08
summary: How I let the sales team forward emails to a CRM I built, and how it checks that an email really comes from who it says.
shortTitle: Email your CRM
---

The [sales CRM I built for Prebona](/projects/prebona-crm/) has an Inbox: paste in meeting notes or an email, and an AI agent suggests updates that a salesperson reviews and applies. Pasting still means switching to the CRM, though, so the next step was to let salespeople just send an email, which they already do all day. Forward a customer thread, or BCC the CRM when you reply, and a few seconds later it's in your Inbox with suggestions waiting.

It's my favorite feature in the app. The AI side is covered on the [project page](/projects/prebona-crm/), so this post is about the other half of the work, which was making sure an email really comes from the person it claims to be from.

## How it works

Each organization gets its own Inbox address on a subdomain I route through Cloudflare. The CRM runs on Supabase with no app server of my own, so email-in added two moving parts:

{% include "diagrams/email-in.svg" %}

The Worker is deliberately dumb. It parses the email with [postal-mime](https://github.com/postalsys/postal-mime) and posts the result to the Edge Function. If the function is down, the Worker fails the delivery and the sending mail server tries again later. All the decisions happen in the function.

## Is this email really from that person?

The `From:` header is just text, so anyone can send an email claiming to be your top salesperson. Luckily the email world has mostly solved this. When Cloudflare receives a message it checks SPF, DKIM and DMARC and adds the result as a header:

```
Authentication-Results: mx.cloudflare.net;
  dkim=pass header.d=acme.com;
  spf=pass smtp.mailfrom=acme.com;
  dmarc=pass header.from=acme.com
```

The function accepts the sender only if:

1. The header really is Cloudflare's. A sender can add their own fake `Authentication-Results` headers further down, so only the first one counts, and only if it says `mx.cloudflare.net`.
2. DMARC passed for the From domain, or a DKIM signature passed for that domain or a parent domain.

SPF alone isn't enough. It checks the envelope sender rather than the From address you see, and it breaks as soon as mail is forwarded. DKIM survives forwarding because the signature travels with the message, which is what lets a company forward a nicer address like `crm@theircompany.se` to its Inbox address.

A verified sender is only half the answer. One Postgres function takes the `To` and `From` addresses: `To` picks the organization, and `From` has to belong to a member of it who is allowed to edit. If any check fails, the function still answers `200 OK` and drops the email silently, so nobody can probe which addresses work. I log the reason instead.

## Running without a user

When a salesperson pastes a note in the app, the AI runs with that salesperson's login, so Row Level Security limits everything it can see. An email has no logged-in user, so the function has to run as the service role, which bypasses RLS. I didn't love that, so I kept what it can do small:

- Every lookup the AI makes takes the organization id as an explicit argument.
- It never writes CRM records, only one Inbox item owned by the salesperson plus suggestions. Applying them goes through the normal app as the real user.
- A unique constraint on the Message-ID turns a retried delivery into a no-op.

From there the email goes through the same AI pipeline as a pasted note. The only addition is a paragraph of context: who forwarded it, that the salesperson and the Inbox address aren't customer contacts, and that the email should be dated from when it was sent rather than forwarded.