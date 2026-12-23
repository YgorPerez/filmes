// PROTOTYPE (#3158). Waits until the computer is calm: under 30% for 10 s.
import { idle } from './chrome.ts'
let calm = 0; const until = Date.now() + Number(process.argv[2] ?? 200) * 1000; const seen: number[] = []
while (calm < 5 && Date.now() < until) { const l = await idle(2000); seen.push(l); calm = l < 30 ? calm + 1 : 0 }
console.log(calm >= 5 ? 'calm' : 'STILL LOADED', seen.join(' '))
