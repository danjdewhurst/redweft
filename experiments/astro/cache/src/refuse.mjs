// Reproduce a failed session write without saving any identifiers or values.
export const probe = { forms: 0, writes: 0 };

export default function driver() {
  return {
    getItem() { return null; },
    setItem() {
      probe.writes++;
      throw new Error('Synthetic session outage');
    },
  };
}
