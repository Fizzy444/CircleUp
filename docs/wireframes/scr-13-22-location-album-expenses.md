# Wireframe Specifications — SCR-13 to SCR-22 (CU-102)

Covers **Map & Location**, **Album & Folders**, and **Expenses** using CircleUp's established design language:
* **Web:** Dark slate workspace (`--bg-dock: #1e1f22`, `--bg-rail: #2b2d31`, `--bg-main: #313338`, `--accent: #5865f2`, `--green: #23a55a`, `--danger: #da373c`, **DM Sans**).
* **Mobile:** Clean light utilitarian surface (`#f4f7f5` canvas, `#17603e` primary, `#172b22` ink, `#4e6055` secondary, `#d7e1da` borders).

Coordinate with Prakash for **Album & Folders (`SCR-16`–`SCR-19`)** and **Expenses (`SCR-20`–`SCR-22`)**.

## SCR-13 — Group Map & Live Sharing Overview
* **Header:** Group name, active-sharing count chip (`2 sharing`), refresh button, primary action (`Share location` / `Stop sharing`).
* **Canvas:** Full-bleed interactive map surface showing:
  * Active member markers (initials avatar badge + freshness ring: solid green < 2m, muted grey when stale).
  * One-time expiring pins (square pin badge with label + countdown e.g. `18m left`).
* **Drawer / Side panel:** Active sharers list with last-updated relative time, stale indicator, and active pins list with creator delete button.
* **Empty / Disabled states:** If `features.location.enabled === false`, render crisp inline policy banner; if no sharers, show clear empty state with CTA.

## SCR-14 — Share Location Sheet
* **Duration selector:** Segmented flat controls (`15m`, `1h`, `4h`, `8h`, `24h` capped by `location.maxSharingSeconds`).
* **Privacy summary:** "Only members of `<Group>` can view your live location until `<time>` or until you stop."
* **Actions:** `Start sharing` (primary) / `Cancel`.
* **Active indicator:** Persistent bar across workspace whenever `session.status === ACTIVE` with live expiry time and one-tap `Stop sharing`.

## SCR-15 — Drop One-Time Expiring Pin
* **Inputs:** Pin label (`1–120` chars), latitude/longitude (from map tap or GPS button), expiry preset (`30m`, `1h`, `6h`, `24h`).
* **Validation:** Client mirrors backend bounds (`lat ∈ [-90, 90]`, `lng ∈ [-180, 180]`, required label).
* **Actions:** `Drop pin` / `Cancel`.

## SCR-16 — Shared Album Grid (coordinate with Prakash)
* **Toolbar:** Folder filter chips, quota usage bar (`used / groupStorageQuotaBytes`), `Upload photo` button.
* **Grid:** Responsive square thumbnail tiles (2 cols mobile, 4–5 cols desktop) with subtle `1px` dividers and zero drop-shadow clutter.

## SCR-17 — Folder Management & Cover Picker (coordinate with Prakash)
* **Header:** Folder name, photo count, admin-only `Change cover` / `Delete folder`.
* **Cover picker:** Grid of existing folder thumbnails with selected border ring (`2px solid accent`).

## SCR-18 — Photo Upload Sheet (coordinate with Prakash)
* **Picker:** Drag-and-drop on web / camera + library picker on mobile.
* **Progress:** Upload bytes progress separate from thumbnail processing state. Shows clear error when exceeding `media.maxImageBytes` or quota.

## SCR-19 — Photo Viewer & Delete/Report (coordinate with Prakash)
* **Stage:** Full-bleed image, metadata footer (uploader, timestamp — EXIF GPS stripped), actions (`Download`, `Delete` for uploader/admin, `Report`).

## SCR-20 — Expenses List & Group Summary (coordinate with Prakash)
* **Summary strip:** Total spent, your net balance (green owed to you / red you owe), `Settle up` button.
* **List:** Flat rows with description, payer, formatted minor-unit amount, split badge (`Equal` / `Exact` / `%`).

## SCR-21 — Add / Edit Expense (coordinate with Prakash)
* **Inputs:** Description, amount (currency + decimal input serialized to integer minor units), payer selector, split type tabs (`Equal`, `Exact`, `Percentage`), per-member allocation inputs with live remainder validation (`sum === total`).

## SCR-22 — Balances & Settle Up (coordinate with Prakash)
* **Simplified debts:** Minimal transfer rows (`A → B • amount`), `Record settlement` button, confirmation dialog, and settlement history log.

## Accessibility & States Checklist
* Every interactive control ≥ 36px desktop / 48px mobile tap target.
* All status changes use `role="status"` / `accessibilityLiveRegion="polite"`.
* Errors use `role="alert"` / `accessibilityRole="alert"` with inline retry.
* Respects `prefers-reduced-motion`.
