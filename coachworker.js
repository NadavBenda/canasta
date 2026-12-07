import { parentPort, workerData } from 'node:worker_threads';
import { coachEval, coachPre } from './bot.js';
const stop = new Int32Array(workerData.stop);
parentPort.on('message', ({ id, type, v, a, budget, extra }) => {
  let r = null;
  const stopped = () => Atomics.load(stop, 0) === id;
  try { r = type === 'pre' ? coachPre(v, budget, undefined, stopped) : coachEval(v, a, budget, undefined, stopped, extra); } catch (e) { console.error('coach failed', e); }
  parentPort.postMessage({ id, r });
});
