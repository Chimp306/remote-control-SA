// The page owns the session clock, connections and stop state. A worker sends
// scheduling hints only. Delayed ticks never carry commands or session state.
setInterval(() => postMessage(Date.now()), 100);
