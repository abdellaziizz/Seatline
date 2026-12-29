// The ONLY place that knows where the session token lives. Swap localStorage
// for something else (an httpOnly cookie, memory) by changing this file.
// Never log the token.
const KEY = "seatline-token";

export const getToken = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const setToken = (token) => {
  try {
    localStorage.setItem(KEY, token);
  } catch {
    // storage blocked (private mode): the session lasts until the tab closes
  }
};

export const clearToken = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
};
