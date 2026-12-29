// Short, readable form of a uuid for the screen. The LAST 8 characters:
// our ids are uuidv7, whose first characters are a timestamp, so two ids
// made a minute apart would share the same prefix.
export const shortId = (id = "") => String(id).slice(-8).toUpperCase();
