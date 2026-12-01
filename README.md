# Last Mile Outpost: Dispatch Rush
Real-time delivery operations roguelite: three short waves, one upgrade card per break.

Open index.html offline and press Start. Each run gets a random seed (add `?seed=42` to the URL to replay one). English is the default; Korean is in the header. Sound starts after your first click; the speaker button mutes it.

Contract: after all three waves, at least 70% on time, at most 20% late, and cash at least 0. Early deliveries count neither as on time nor late. Waves 2 and 3 each get an announced twist (kitchen jam, traffic, road closures); the wave-end screen shows what made orders late and which upgrade answers the next twist. See DESIGN.md for rules and ASSETS.md for credits.

Validation: node --test tests/sim.test.cjs; node tests/browser-smoke.cjs (temporary local Chrome profile; set SHOTS=dir to save screenshots); node tools/compare-strategies.cjs for the balance tables.

[Play the single-wave retry scenario](first-wave.html).
