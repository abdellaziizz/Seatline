// The API has no event images. Pick one of the bundled pictures by hashing
// the event id, so an event always gets the same one. They are decorative
// (not photos of the real event), so they get alt="".
export const EVENT_IMAGES = [
  "/events/event-1.webp",
  "/events/event-2.webp",
  "/events/event-3.webp",
  "/events/event-4.webp",
  "/events/event-5.webp",
];

// FNV-1a: tiny, stable, well spread for uuid strings.
export const hashString = (value) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
};

export const eventImage = (eventId = "") =>
  EVENT_IMAGES[hashString(String(eventId)) % EVENT_IMAGES.length];
