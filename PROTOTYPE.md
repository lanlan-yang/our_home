# Cabin Decoration and Save Prototype

> **Throwaway prototype.** This branch compares three cabin-decoration workflows. It saves only in page memory and reloads the initial room.

## Question

How should an ordinary owner select, place, move, rotate, remove, undo, and save furniture inside one cabin, and which parts work on both desktop and mobile without making the phone experience fragile?

## Run

```powershell
npm install
npm run dev
```

Open <http://127.0.0.1:4176/?variant=A>. Use the bottom pill or left/right arrow keys to switch variants. To try on a phone connected to the same LAN:

```powershell
npm run dev -- --host 0.0.0.0
```

Then open `http://<computer-lan-ip>:4176/?variant=A` on the phone.

## Variants

- **A — Room-first:** the room fills the screen. Pick furniture from a bottom drawer and drag it; controls stay beside the room. Hard grid snap and 45° rotation.
- **B — Workstation:** catalog, room, and inspector sit in three desktop panels. Free placement is the default; a 16-unit grid and 15° rotation are available. Mobile collapses the panels but remains the more advanced workflow.
- **C — Stamp deck:** pick a large furniture card, tap the room to stamp it, then adjust with one-shot placement and large controls. Mobile-first, hard grid snap and 90° rotation.

All variants share the same `ply2d` 2.5D room, seven furniture catalog entries, collision checks, an in-memory working copy, an undo stack, one saved layout, and a read-only visitor preview.

## What to test

1. Add furniture, drag it, rotate it, remove it, and undo several times.
2. Try to place blocking furniture into a wall or another blocking item; the footprint should turn invalid.
3. Make changes without saving, open **访客视角**, and confirm only the saved layout is visible.
4. Save, reopen visitor view, and confirm the new layout becomes visible.
5. Try the most awkward operation on a representative phone viewport: adding, moving, rotating, and removing.

No backend, networking, accounts, image assets, persistence, or production code are included.
