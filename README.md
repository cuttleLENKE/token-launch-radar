# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ljfzxhlekljn304-source/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ljfzxhlekljn304-source/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot and ranks every eligible protocol that records no token by expected launch value — a fitted estimate of what a launch would be worth, multiplied by a fitted estimate of the odds that it launches within two years — then renders a sortable, filterable static dashboard whose detail view shows each expected value's build-up, the value model's own residual range, the season economics behind a Farm / Marginal / Skip verdict, and a farm plan generated from the protocol's own chains, category and TVL.

## Model (lib/model.ts, function buildRadar)

Every coefficient is fitted on the snapshot at run time; nothing is carried in.

**Value model.** A median (least-absolute-deviations) regression of ln(market cap / TVL) fitted on the priced peers: the protocols in the snapshot that already record a token, with market cap and TVL both present. A protocol that records no token is never a peer. The median fit replaces least squares because the peers' ln-ratio residuals are heavy-tailed; the gate still scores it on the same mean-squared-error tests. Candidate terms: a size curve in ln(TVL), category offsets shrunk toward zero (the shrinkage strength is itself picked by leave-one-out over a grid that reaches well below the v3 range), 7-day momentum, age since listing (linear + quadratic), chain reach, its size relative to its category mean, and a size-by-reach interaction. (The v4 quadratic size term, size hinge and category TVL share are not offered in v5: retested under the median fit in the build experiments, the enlarged set they produced carried a weakest term at noise scale.)

**Launch-odds model.** A ridge-penalised logistic regression of "records a token", fitted on every protocol with a known listing date; its candidate terms are age (linear + quadratic), size, momentum, chain reach, category TVL share, relative size, the quadratic size term, a momentum-by-size interaction, and an empirical-Bayes category base rate — each category's token prevalence among the fitting rows, shrunk toward the global prevalence (prior strength 10), computed from the fitting rows alone with each training row's own label left out of its feature — for a training row, both the category sum and the global-prevalence prior are recomputed without that row (prior (total − y_i)/(N − 1)). Shrunk category offsets are not offered in v5: beside the base-rate term their ablation margin fell to noise scale in the build experiments. An age hinge above three years passed the plain gate in screening but also passed it under shuffled labels, so it is not offered either. For a protocol still without a token at age a, the fitted prevalence curve F is read cross-sectionally: odds = (F(a+2) − F(a)) / (1 − F(a)), its other terms held at today's values. That is a cross-sectional estimate from the snapshot's record, not a cohort follow-up, and the dashboard says so. Protocols with no listing date carry the board's mean odds, labelled as such.

**Term gating.** No term is in either model by assertion. Candidates enter by greedy forward selection and must improve BOTH held-out tests fitted on the snapshot: leave-one-out over the fitting universe, and a walk-forward split by listing date (fit the older-listed 60%, test the newer 40%); each kept term must also still clear the same bar as an ablation of the final model. Value terms are scored on mean squared error of ln ratio; odds terms on Brier score. A deterministic noise term built from a hash of the slug is tested against each final model as a control and must fail. The kept/rejected table, with both scores for every candidate, is computed at run time and printed on the dashboard; the v2 radar's hand-set momentum, longevity and reach corrections stood as candidates like any other, and the tests decided their fate.

**Ranking and ranges.** Rows rank by expected value = fitted value × launch odds. Each row's value range is the interquartile range of the value model's own leave-one-out residuals on the priced peers, and its rank range counts how far the rank could move inside those ranges. A held-out check — the value model's leave-one-out predictions on the priced peers themselves, median miss and share within ×2 — is printed on the dashboard; the term search read those same scores, so it is a calibration check, not a fresh test.

**Farm verdicts.** Each plan is priced from its own figures at stated benchmarks (time at $25/h, the deposit at 4%/yr opportunity cost): season cost = gas + time + deposit opportunity; expected share = the position's strict pro-rata slice of the expected launch value. Farm when the share covers the full season cost, Marginal at 0.30× cover or better, otherwise Skip. Non-Skip rows carry the full de-templated plan from v2's generator (steps, deposit sizes and cadences derived from that row's own chains, category and TVL); Skip rows carry the verdict, the numbers behind it, and the binding cost.

**Scope.** Unchanged from v2: of the protocols recording no token, the board leaves out the Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories, names carrying a whole word wrapped, staked or staking, names ending in a version marker, and names beginning with an exchange name. The dashboard accounts for every protocol in the snapshot exactly once: priced peer, tokenised but unpriced, ranked, or screened out with the reason counted. Deterministic: the same input produces byte-identical output.

## Run it

```sh
mkdir -p /tmp/io/input /tmp/io/output && cp snapshot.json /tmp/io/input/ && MAKEFUN_OUTPUT_DIR=/tmp/io/output node main.ts --input /tmp/io/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=z0bnqxry&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
