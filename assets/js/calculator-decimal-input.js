/* Normalize typed decimals without editing the field or changing its magnitude. */
(function (root) {
  'use strict';
  function normalize(raw, locale = root.navigator?.language) {
    let text = String(raw ?? '').trim().replace(/[\u00a0\u202f]/g, ' ');
    if (/\s/.test(text)) {
      if (!/^[+-]?[1-9]\d{0,2}(?: \d{3})+(?:[.,]\d*)?$/.test(text)) return null;
      text = text.replaceAll(' ', '');
    }
    const canonical = value => value.replace(/^\+/, '').replace(/^(-?)\./, (_, sign) => sign + '0.').replace(/\.$/, '');
    // A plain dot remains a decimal in all locales, including in shared links and examples.
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return canonical(text);
    const commaDecimal = /^[+-]?(?:\d+,\d*|,\d+)$/.test(text);
    if (/^[+-]?[1-9]\d{0,2}(?:\.\d{3})+,\d*$/.test(text)) return canonical(text.replaceAll('.', '').replace(',', '.'));
    const groupedUS = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/.test(text);
    const commaLocale = commaDecimal && new Intl.NumberFormat(locale).formatToParts(1.1)
      .some(part => part.type === 'decimal' && part.value === ',');
    if (groupedUS && !commaLocale) return canonical(text.replaceAll(',', ''));
    return commaDecimal ? canonical(text.replace(',', '.')) : null;
  }
  root.FynxDecimalInput = {normalize};
})(typeof window === 'undefined' ? globalThis : window);
