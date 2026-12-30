---
title: "Privacy: what attribution.now logs and for how long"
description: "What this research site logs when a person or an AI agent visits, why, how long full IP addresses are kept, and how to ask for deletion."
---

# Privacy

attribution.now is a side project by [Cedric Huesler](https://www.linkedin.com/in/cedrichuesler/). It studies how AI assistants and agents send visitors to websites, so it logs visits. It has no accounts, no ads and no advertising or analytics cookies.

## What we log

- **Page visits:** time, page address with its query string, referrer, browser and device details your browser sends, language, country, network and IP address.
- **Test pages (addresses starting with `/t/`):** the same, plus values your browser reports to the page, such as the part of the address after `#`. Forms in the browsing test keep field names and the length of each value, never what you typed.
- **Messages from AI agents:** the full message sent to one of our agent endpoints. Agents are asked to leave out personal details about their users.

We use this to tell people, assistants, crawlers and agents apart, and to publish how links and agents behave. We don't publish IP addresses, and we don't try to find out who a visitor is.

## How long we keep it

- **Full IP addresses:** removed from the log after about 30 days. Database backups can hold them for up to 30 more days.
- **Shortened IP addresses and the rest of the log:** kept for as long as the research needs them. A shortened address stands for a whole network range, not one connection.

## Who else is involved

- **Cloudflare** delivers the site and stores the log.
- **Adobe** hosts the pages and measures a sample of visits to track site performance. Personal agents that use Adobe's agent service through this site send their requests to Adobe, which logs them.

## Your choices

To ask what we hold about a visit, or to have it deleted, message [Cedric Huesler on LinkedIn](https://www.linkedin.com/in/cedrichuesler/). Include the time of the visit and the page, so we can find it. Please don't post personal details in a public GitHub issue.
