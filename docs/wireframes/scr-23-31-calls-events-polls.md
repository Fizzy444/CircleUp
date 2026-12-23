# Wireframe Specifications — SCR-23 to SCR-31 (CU-103)

Covers **Calls & Incoming Ringing**, **Events**, and **Polls** aligned with CircleUp's flat utilitarian dark-slate (web) and forest-green (mobile) themes.

Coordinate with Prakash for **Events (`SCR-26`–`SCR-28`)** and **Polls (`SCR-29`–`SCR-31`)**.

## SCR-23 — Group Calls Hub & History
* **Header:** Active call strip (if a call is `PENDING` or `ACTIVE`) with participant count, call type icon (`Audio` / `Video`), and `Join` button; otherwise `Start audio call` / `Start video call` buttons.
* **Limits notice:** Subtle muted line showing `Max 8 participants • 60 min limit` from effective config (`CFG-18`, `CFG-19`).
* **History list:** Flat rows with call type, host, status pill (`Ended`, `Cancelled`, `Active`), duration, timestamp, and participant count.

## SCR-24 — In-Call Room Screen
* **Participant grid:** Equal flat tiles (`1`–`2` full split, `3`–`4` 2×2, `5+` responsive grid). Initials avatar shown when camera is off; subtle green ring when speaking.
* **Control dock (flat bottom bar):**
  * `Mute / Unmute` (mic icon)
  * `Camera On / Off` (video calls)
  * `Speaker / Audio Route` (mobile)
  * `Leave` (neutral outline)
  * `End call for all` (host/admin only, danger red `#da373c`)
* **Resilience banner:** Inline reconnect state if LiveKit disconnects momentarily; `Rejoin` button if dropped.

## SCR-25 — Incoming Call Ringing (Web Banner & Mobile Full-Screen Modal)
* **Web:** Compact top-right / top-bar flat alert banner (`#2b2d31`, `1px` border, green pulse dot, caller name, group name, `Audio` / `Video`, `Accept` green button, `Decline` danger outline).
* **Mobile:** Full-screen incoming call sheet with group title, caller avatar initials, call type label, and large 56px+ `Decline` / `Accept` buttons.
* **Push handling:** Tapping `call.incoming` push notification deep-links directly into `SCR-25` (or `SCR-24` if accepting).

## SCR-26 — Events List (coordinate with Prakash)
* **Tabs:** `Upcoming` / `Past` / `Cancelled`.
* **Row:** Date block, title, place label, RSVP counts (`Going`, `Maybe`, `Declined`), quick RSVP toggle.

## SCR-27 — Create / Edit Event with Place Picker (coordinate with Prakash)
* **Inputs:** Title, description, start/end date-time, location search (recommended places + custom address).
* **Actions:** `Save event` / `Cancel event` (notifies all attendees + cancels linked pending call).

## SCR-28 — Event Detail & Call Group (coordinate with Prakash)
* **Body:** Full schedule, place map preview, attendee list grouped by RSVP (`Going` / `Maybe` / `Declined`).
* **Actions:** RSVP segmented toggle, `Start event call` (invokes `CallsService.StartCall` with `eventId`).

## SCR-29 — Polls List (coordinate with Prakash)
* **Status chips:** `Open` (with countdown to close), `Closed` (winner badge).

## SCR-30 — Create Place Poll (coordinate with Prakash)
* **Inputs:** Question/title, closing time, dynamic option rows (recommended places or custom text, min 2 options).

## SCR-31 — Vote, Live Results & Close Poll (coordinate with Prakash)
* **Options:** Flat selectable rows showing live horizontal percentage bar fill after voting or on close.
* **Close flow:** Host/admin `Close poll` → displays winner (or tie-breaker) and one-tap `Create event from winner`.

## Accessibility & States Checklist
* Disabled feature toggles (`features.calls.enabled`, `features.events.enabled`, `features.polls.enabled`) disable creation buttons and show policy explanation.
* Clear keyboard shortcuts & focus traps on incoming call banner and modals.
* Zero reliance on color alone: all status pills include text labels (`Active`, `Ended`, `Cancelled`, `Stale`).
