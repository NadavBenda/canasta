#!/bin/bash
# Calibration of "hard and bold": 4 workers, one (a, p) each, HOURS hours, a line per round.
cd "$(dirname "$0")" || exit 1
NODE=/home/rooti/.local/node/bin/node
END=$(( $(date +%s) + ${HOURS:-14}*3600 ))
worker() { local fails=0; while [ "$(date +%s)" -lt "$END" ]; do local t0=$(date +%s)
  nice -n 19 "$NODE" calib4.mjs $2 $3 3 0.25 >> out5/c_$2_$3.jsonl 2>> out5/err.log
  if [ $(( $(date +%s) - t0 )) -lt 20 ]; then fails=$((fails + 1)); else fails=0; fi
  if [ $fails -ge 5 ]; then echo "worker $1 stopped: 5 quick failures $(date '+%F %T')" >> out5/err.log; return; fi; done; }
worker 1 0 1.5 & worker 2 0.5 1.5 & worker 3 1 1.5 & worker 4 1 2 & wait
date '+finished %F %T' >> out5/done.txt
