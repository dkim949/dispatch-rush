# Dispatch Rush · design brief
**Genre:** real-time logistics management roguelite prototype. A delivery operations sim with the tempo and wave reward cadence of a survivor-like, not an action game or a shelter defense game.

**Pitch:** Run a last-mile network through three increasingly hard demand waves. Tune rider capacity and customer promises on the fly to meet service levels without running out of cash.

**Core loop:** watch orders and KPIs → change staffing or promise buffer → see the next orders settle → earn fares → buy one of three distinct upgrades between waves → take on the next wave.

- Default contract: cumulative on-time ≥70%, late ≤20%, final cash nonnegative. Open orders do not enter live rates until resolved. Early is a third category, so increasing promises is not a free advantage. A longer promise also lowers the fare.
- Live levers: riders on shift (wages only for riders who have joined or are delivering; 2–3-minute call-up; a benched rider finishes their delivery and can be restored without a new call-up) and promise buffer (−3 to +3 minutes, new orders only; customers refuse promises over 15 minutes). The dispatch queue itself is automatic.
- Fares: 4.5 + route minutes; promising more than the natural trip (prep + route + 4) costs 0.8 per extra minute; late −4, early −2. Long promises therefore cost money and risk early arrivals.
- Wave end: no new orders after the wave clock; after a 12-minute grace, orders not yet out the door are cancelled (late only if their promise already passed, otherwise "undelivered", which still counts against on-time). Riders already en route always finish.
- Three problems, three upgrades (one per break): **Depot** = kitchen backlog (+1 prep lane; level 2 also −1 prep minute). **Rider pool** = rider shortage (cap +2, call-up −1 min, wages −20%). **Data** = bad promises (forecast reads road closures and the rider queue; level 2 also the kitchen line). Without Data the forecast knows prep, route and announced traffic/weather only.
- Run twists: waves 2 and 3 each get a seeded twist, announced before the wave: kitchen (+2 prep min), traffic (+2 travel min), storm (0–4 min road closures). Reading the twist and the lateness-cause bar is the main skill; a fixed build order wins less often.
- Balance target (tools/compare-strategies.cjs, 30 and 150 seeds, competent bot that adapts riders and promises): no upgrades ≈ 5%; best fixed orders 50–70%; twist-reading picks ≈ 80–85%; seed 42 (storm/traffic) is winnable but not easy.
- Fixed sample contract: lunch, evening rush, winter rain. The rain lengthens travel, adds route noise, raises wages and slows recruitment. It is not an estimate of real delivery performance.
- At 1× one simulated minute is 0.7 seconds. Manual stepping is available; players explicitly start each wave. English by default and Korean via the header.
- Next tuning priorities: multiple viable builds across more seeds; rolling SLA metrics; clearer cash flow and forecasts; permanent rider contracts vs surge pricing; risk-aware prediction; analytics in a post-run recap. No public deployment or company data.
