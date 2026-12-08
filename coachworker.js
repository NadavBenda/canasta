import { parentPort, workerData } from 'node:worker_threads';
import { coachEval, coachPre, coachFill } from './bot.js';
const stop = new Int32Array(workerData.stop);
let last = null; // the latest study, with its deals, so a dropped move can be filled in when the person picks it
parentPort.on('message', ({ id, type, v, a, budget, extra, pre, idx }) => {
  let r = null;
  const stopped = () => Atomics.load(stop, 0) === id;
  try {
    if (type === 'pre') { r = coachPre(v, budget, undefined, stopped); if (r) { last = { id, v, ...r }; delete r._bases; } }
    else if (type === 'fill') r = last && last.id === pre ? coachFill(last, idx) : null;
    else r = coachEval(v, a, budget, undefined, stopped, extra);
  } catch (e) { console.error('coach failed', e); }
  parentPort.postMessage({ id, r });
});
