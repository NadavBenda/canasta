#!/bin/bash
# New hard vs old hard, 4 workers, HOURS hours, results every 5 rounds.
cd "$(dirname "$0")" || exit 1
NODE=/home/rooti/.local/node/bin/node
END=$(( $(date +%s) + ${HOURS:-3}*3600 ))
worker() { local fails=0; while [ "$(date +%s)" -lt "$END" ]; do local t0=$(date +%s)
  nice -n 19 "$NODE" evalbots.mjs 5 0.25 >> out2/w$1.jsonl 2>> out2/err.log
  if [ $(( $(date +%s) - t0 )) -lt 20 ]; then fails=$((fails + 1)); else fails=0; fi
  if [ $fails -ge 5 ]; then echo "worker $1 stopped: 5 quick failures $(date '+%F %T')" >> out2/err.log; return; fi; done; }
for i in 1 2 3 4; do worker $i & done; wait
date '+finished %F %T' >> out2/done.txt
