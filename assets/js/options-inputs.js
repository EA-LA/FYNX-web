(function (root) {
  'use strict';

  // Keep the original decimal text for the exact profit-target calculation.
  const decimal = /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/;
  function parse(raw) {
    const text = String(raw ?? '').trim();
    if (text.length > 30 || !decimal.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    // Inspect fractional digits before Number conversion so rounding cannot turn 1.000…1 into 1.
    return { text, integer: Number(whole), hasFraction: /[1-9]/.test(fraction) };
  }

  function amount(raw) {
    const value = parse(raw);
    return value && (value.integer < 1e12 || value.integer === 1e12 && !value.hasFraction)
      ? value.text : null;
  }

  function contracts(raw) {
    const value = parse(raw);
    return value && !value.hasFraction && value.integer >= 1 && value.integer <= 1e9
      ? value.text : null;
  }

  const inputs = Object.freeze({ amount, contracts });
  if (typeof module !== 'undefined' && module.exports) module.exports = inputs;
  else root.FynxOptionsInputs = inputs;
})(typeof window === 'undefined' ? null : window);
