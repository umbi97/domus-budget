/** A file nothing can be imported from, and why: the end of a key that starts
    with `import.unreadable.` in the catalogues. */
export class Unreadable extends Error {
  /** @param {'notTable' | 'oldExcel' | 'damaged' | 'tooLarge' | 'browser' | 'noEntries'} reason */
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
