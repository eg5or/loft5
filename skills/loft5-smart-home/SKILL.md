---
name: loft5-smart-home
description: Integrate an authorised LOFT5 twin with the separate server-side Home Assistant adapter.
---

Keep bindings on the host. Start with a fake transport and an explicit read allowlist. Use [bridge documentation](../../docs/twin.md). Keep storageKey false for live views. Never embed credentials or physical device IDs in scene, browser code, export or logs. Present stale readings explicitly. For separately authorised physical control, restrict to named lights. Show the real target and requested value before the one-shot confirmation. Require a later observation before displaying a changed state. Never retry after a timeout.
