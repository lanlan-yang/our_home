# Layered Avatar Identity Prototype

> **Throwaway prototype.** This branch compares cumulative avatar detail layers on the selected A “溪畔花田” map. It saves no state.

## Question

How can v0.1 show recognizable human details—hairstyle, hair color, facial hair, faces—and then layer headwear and outfit silhouettes on top without losing phone readability, names, bubbles, or 2D fallback clarity?

## Run

```powershell
npm install
npm run dev
```

Open <http://127.0.0.1:4178/?variant=A>. Use the bottom pill or left/right arrow keys to switch layers. To try on a phone connected to the same LAN:

```powershell
npm run dev -- --host 0.0.0.0
```

Then open `http://<computer-lan-ip>:4178/?variant=A` on the phone.

## Cumulative layers

- **A — Detailed base:** every character has a visible hairstyle (shoulder bob, side-part short, bun, curly, ponytail, buzz, long, short curls), hair color, face, eyes, nose, and facial hair (clean, stubble, mustache, full beard, goatee, big beard, handlebar). Clothing color remains a secondary cue.
- **B — Detailed base + headwear:** the same detailed people add straw hat, rabbit ears, flower crown, headphones, cap, bow, bucket hat, sprout, or the player's flag cap.
- **C — Detailed base + headwear + outfit:** keep both lower layers and add gardener, fisher, painter, hiker, tea master, cook, musician, flower keeper, and guide silhouettes, aprons, baskets, backpacks, tools, long coats, and props.

The selected map remains **A · 溪畔花田** in all variants. The expandable “身份对照表 · 9 人” lists the actual combined features for each layer. Names and bubbles have been raised above tall hair/headwear. All layers share map collision, click paths, WASD, joystick, minimap, chat bubbles, and the `ply2d` 2.5D / ordinary 2D render switch.

## What to judge

1. Are hairstyles and facial hair visibly readable in 2.5D and ordinary 2D at desktop and phone scale?
2. Does removing A's pure color-card approach make friends feel more like people?
3. At layer B, are hair/beards still visible beneath headwear?
4. At layer C, do outfits and props add personality without hiding the person or making the phone scene noisy?
5. Do names and chat bubbles remain readable above the combined details?
6. What should be fixed defaults, what should each resident choose once during activation, and what should be deferred to later versions?

No skin shop, free face sculpting, dynamic outfit mixing, networking, accounts, persistence, or production art is included.
