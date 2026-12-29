// What is cached for events, under which keys, and how it is invalidated.
//
// CACHED:     GET /api/events (list pages)  and  GET /api/events/:id (detail)
// NEVER:      seats, holds, orders, payments. Seat state changes every second;
//             a stale "available" would sell a seat that is gone. Postgres is
//             the only source of truth for those (decision 19).
import config from "../config/config.js";
import {
  getOrLoad,
  getVersion,
  bumpVersion,
  delKeys,
  ttlWithJitter,
} from "./cache.js";

// v1 = key FORMAT version: change it when the cached shape changes, so a
// deploy never reads data written by the old code.
const PREFIX = "seatline:v1";
export const eventKey = (id) => `${PREFIX}:event:${id}`;
export const LIST_VERSION_KEY = `${PREFIX}:events:list:version`;
const listKey = (version, page, limit) =>
  `${PREFIX}:events:list:${version}:p=${page}:l=${limit}`;

const ttl = () =>
  ttlWithJitter(config.cache.eventTtlSeconds, config.cache.jitterSeconds);

// Detail: { value, hit }
export const cachedEvent = (id, loader) =>
  getOrLoad(eventKey(id), ttl(), loader);

// List: the key contains the list version, so one INCR invalidates every page.
export const cachedEventList = async (page, limit, loader) => {
  const version = await getVersion(LIST_VERSION_KEY);
  if (version === null) return { value: await loader(), hit: false }; // Redis down
  return getOrLoad(listKey(version, page, limit), ttl(), loader);
};

// Call AFTER the database write succeeded (decision 23). Never throws.
export const invalidateEvent = async (id) => {
  await delKeys(eventKey(id));
  await bumpVersion(LIST_VERSION_KEY);
};
export const invalidateEventList = () => bumpVersion(LIST_VERSION_KEY);
