# Dispatch Rush

Open [index.html](index.html) offline and select **Start Shift**. The header has play/pause, clock speed and EN/KO. At 1× a game minute takes 1.2 seconds. At 2× it takes 0.6 seconds. Use **+1 min** to pause and advance exactly one game minute.

For a single lunch rush with immediate replay, open [first-wave.html](first-wave.html).

Operate the same neighborhood through lunch, evening rush and winter rain. At each wave's first surge, check how many orders will arrive in the next four minutes and choose whether to call one rider or keep the current crew. When multiple houses have orders ready, compare each trip estimate with the time left on its promise. Select a marked house to send the next available rider there. The first such choice pauses the running clock. Select a house to resume with priority or press play to keep the queue order.

Open **Shift settings** to adjust rider headcount or the ETA for incoming orders. Only one rider can be on the way to join at a time. Check the arrival time and wage before calling. Once on shift, idle riders also earn wages. Between waves, spend cash on one upgrade or keep the money. Meet the contract with at least 70% on time, at most 20% late and a nonnegative balance.

Replay this city restores its orders, twists, two riders, zero promise adjustment and 30 cash. Refresh for a different city, or open `index.html?seed=42` to play the measured example.

[Playtest and balance record](RUN-RECORD.md). Checks use local Node and the installed Chrome, with no package installation.

    node --test tests/*.test.cjs
    node tests/first-wave-browser.cjs
    node tests/browser-smoke.cjs
    node tests/browser-smoke.cjs --paired
    node tools/compare-decisions.cjs
    node tools/compare-strategies.cjs
