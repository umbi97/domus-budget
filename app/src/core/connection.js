// How this device stands with the server, as one word and what is left over.
//
// sync.js says what the last attempt met. That is not yet what a person needs
// to know: "synced" with an entry still on this device only is not up to date,
// and a refused entry matters just as much away from home.

const SETTLED = { revoked: 'revoked', code_required: 'code', offline: 'offline', unreachable: 'unreachable' };

/** The rung of the ladder to show: DESIGN.md, "The Named State Rule". */
export function rungOf({ state, pending, refused }) {
  if (SETTLED[state]) return SETTLED[state];
  if (state === 'syncing') return 'syncing';
  if (refused > 0) return 'refused';
  // Written before the code was narrowed to reading, or during this very sync.
  if (pending > 0) return 'waiting';
  return state === 'idle' ? 'idle' : 'synced';
}

/** What the rung does not already say by itself. */
export function leftOver({ state, pending, refused }) {
  const rung = rungOf({ state, pending, refused });
  return {
    pending: rung === 'waiting' ? 0 : pending,
    refused: rung === 'refused' ? 0 : refused,
  };
}

/** Whether the server is out of reach. While it is being asked once more that is
    not known yet, and it stays as it was: what is said about it must not come and
    go with every attempt. */
export const awayAfter = (away, state) => (
  state === 'syncing' ? away : state === 'offline' || state === 'unreachable');
