// Money is an integer in MINOR units (15000 + "EGP" = EGP 150.00). Add and
// multiply the integers; format only at the very end, in the event's or the
// order's currency. Never a hard-coded "$".
const formatters = new Map();

const formatterFor = (currency) => {
  if (!formatters.has(currency)) {
    formatters.set(
      currency,
      new Intl.NumberFormat("en-US", { style: "currency", currency }),
    );
  }
  return formatters.get(currency);
};

// Digits after the decimal point for a currency (EGP 2, JPY 0, KWD 3).
export const minorDigits = (currency) =>
  formatterFor(currency).resolvedOptions().maximumFractionDigits;

export const formatMoney = (minor, currency) => {
  if (!Number.isInteger(minor) || !currency) return "";
  try {
    return formatterFor(currency).format(minor / 10 ** minorDigits(currency));
  } catch {
    return ""; // not a currency code (e.g. half-typed in a form)
  }
};

export const sumMinor = (values) =>
  values.reduce((total, value) => total + value, 0);
