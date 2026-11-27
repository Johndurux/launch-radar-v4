# Launch Radar v4 — pre-token protocols ranked by implied launch value

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Johndurux/launch-radar-v4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/Johndurux/launch-radar-v4/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for make.fun's **Build the best token launch radar** bounty. It reads a sealed
DefiLlama snapshot of 758 protocols, keeps the ones that record no token and can actually be
farmed, prices each from the protocols that already trade, weights that price by the
category's own record of issuing a token, and writes a static dashboard with a board, a
detail view and a filter.

## What it answers

Not "which protocol has the most TVL", but **which pre-token protocol is worth farming next,
and what to do about it** — with the arithmetic shown, the odds stated, and a farm plan that
carries its own cost and hours.

## The model, in three steps

1. **Peer multiple.** Of the protocols that report both a TVL and a market cap, the median
   `mcap / TVL` per category (the global median where a category has fewer than five peers).
   `lib/model.ts` tests the claim: a small regression on log TVL, seven-day growth, age
   without a token and chain count, then walk-forward and leave-one-out rank agreement. The
   dashboard prints those numbers as they come out, including the terms that did not survive.
2. **Token odds, fitted rather than assumed.** A logistic model on every protocol in the
   snapshot — token or not, 758 rows — over log TVL, log age, chain count and category, with a
   small ridge. It reports what it is worth: Brier 0.20, AUC 0.76, leave-one-out accuracy 0.67,
   and the fitted weight of each term (log age +0.51 and chains +0.78 outweigh log TVL +0.12).
   The dashboard prints the fitted odds beside the category's raw base rate so the difference is
   visible: Risk Curators read 19% as a base rate and 39-43% once age and multi-chain presence
   are accounted for.
3. **Implied launch value** = TVL × peer multiple × category odds. The board shows the three
   columns separately so the arithmetic can be audited rather than trusted.

Farm plans are five steps per row: what to open, what size, what it costs in gas, how long it
is held, and when to leave — closed with a net $/hour on a stated $5,000 position. Above the
board, a **farm now** strip answers the question the value ranking cannot: the three protocols
that pay the most per hour, whatever their value rank, because a $3B protocol that pays 43%
odds on a token still pays a retail position very little.

## What is excluded, and why

Exchanges, bridges, liquid staking and wrapped or staked products record no token but have no
launch to farm, so they are listed separately with a one-line reason each. Every protocol in
the snapshot is accounted for.

## Run it

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Reads `/input/snapshot.json` (or `--input`), writes `out/board.json`, the page's data,
`out/dashboard/` and `out/dossier.json` through the kit's `vendor/makefun-board.ts`.

## Layout

- `main.ts` — reads the snapshot, prices it, writes the board, the page data and the dossier
- `lib/model.ts` — the held-out test behind the value model
- `dashboard/` — `index.html`, `app.css`, `app.js`; no framework, no network, under 64 KB
- `vendor/makefun-board.ts` — the kit's dossier builder, unchanged
- `screenshots/` — the board, a protocol's detail view, and a filtered view

MIT licensed.
