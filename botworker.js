import { parentPort } from 'node:worker_threads';
import { thinkWhy, decide, humanMemory } from './bot.js';
parentPort.on('message', ({ id, v, budget, level, memory, style }) => {
  let a = null, why = [];
  try { ({ a, why } = thinkWhy(v, budget, level, memory, style)); } catch (e) { try { a = decide(memory === 'perfect' ? v : humanMemory(v)); } catch (e2) { console.error('bot failed', e2); } }
  parentPort.postMessage({ id, a, why });
});
