# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ljfzxhlekljn304-source/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ljfzxhlekljn304-source/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot, ranks every eligible protocol that records no token by an implied launch value derived from category-median market-cap/TVL ratios with bounded momentum, inverted-U longevity and reach corrections, and renders a sortable, filterable static dashboard whose detail view shows each value's waterfall, its peer P25–P75 range, and a farm plan generated from the protocol's own chains, a working balance scaled continuously from its TVL, and its 7-day velocity.

## Run it

```sh
mkdir -p /tmp/io/input /tmp/io/output && cp snapshot.json /tmp/io/input/ && MAKEFUN_OUTPUT_DIR=/tmp/io/output node main.ts --input /tmp/io/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=z0bnqxry&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
