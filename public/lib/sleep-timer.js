// Sleep timer: calls onFire after a number of minutes, or when the episode ends.
// "End of episode" is driven by updateEpisode(msLeft, playing) so it follows
// seeking and speed changes, and holds while the podcast is paused.

export const SLEEP_CHOICES = [
  { label: '5 minutes', minutes: 5 },
  { label: '10 minutes', minutes: 10 },
  { label: '15 minutes', minutes: 15 },
  { label: '30 minutes', minutes: 30 },
  { label: '45 minutes', minutes: 45 },
  { label: '1 hour', minutes: 60 },
  { label: 'End of episode', end: true },
];

export function createSleepTimer({ onFire }) {
  let mode = null; // 'minutes' | 'end' | null
  let handle = null;
  let deadline = null;

  const disarm = () => {
    clearTimeout(handle);
    handle = null;
    deadline = null;
  };
  const arm = (ms) => {
    disarm();
    deadline = Date.now() + Math.max(0, ms);
    handle = setTimeout(() => {
      disarm();
      mode = null;
      onFire();
    }, Math.max(0, ms));
  };

  return {
    get mode() { return mode; },
    remainingMs: () => (deadline === null ? 0 : Math.max(0, deadline - Date.now())),
    setMinutes(minutes) {
      mode = 'minutes';
      arm(minutes * 60_000);
    },
    setEndOfEpisode(msLeft, playing) {
      mode = 'end';
      this.updateEpisode(msLeft, playing);
    },
    updateEpisode(msLeft, playing) {
      if (mode !== 'end') return;
      if (playing) arm(msLeft); else disarm();
    },
    clear() {
      disarm();
      mode = null;
    },
  };
}
