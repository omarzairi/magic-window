/**
 * Keeps the open Server-Sent Events streams of magic windows and lets the
 * launcher "summon" them (run the take-over check) through the server.
 */
export function createSummonHub() {
  const clients = new Set();
  return {
    add(res) {
      clients.add(res);
      res.on('close', () => clients.delete(res));
    },
    count() {
      return clients.size;
    },
    broadcast(eventName) {
      // EventSource only dispatches events that carry a data line.
      for (const res of clients) res.write(`event: ${eventName}\ndata: {}\n\n`);
      return clients.size;
    },
  };
}
