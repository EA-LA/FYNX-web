/* One signed-out lesson, hypothetical USD quotes only. No market/account requests. */
(() => {
  'use strict';
  const cents = text => {
    const value = text.trim();
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) return null;
    const [whole, frac = ''] = value.split('.');
    return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  };
  const units = text => /^\d{1,6}$/.test(text.trim()) ? Number(text) : null;
  const fields = [
    ['qdAsk', cents, 1, 'Enter a positive buy price with up to two decimal places.'],
    ['qdBid', cents, 1, 'Enter a positive sell price with up to two decimal places.'],
    ['qdBuyUnits', units, 0, 'Enter a whole number of tokens at the buy price (0 or more).'],
    ['qdSellUnits', units, 0, 'Enter a whole number of tokens at the sell price (0 or more).'],
    ['qdSize', units, 1, 'Enter a positive whole number of tokens to compare.'],
    ['qdFees', cents, 0, 'Enter total fees with up to two decimal places. Use 0 for no fees.'],
  ];
  function compare(values) {
    const numbers = [];
    for (let i = 0; i < fields.length; i++) {
      const [id, parse, min, message] = fields[i], n = parse(values[i] ?? '');
      if (n === null || n < min) return {id, message};
      numbers.push(n);
    }
    const [ask, bid, buyUnits, sellUnits, size, fees] = numbers;
    const capacity = Math.min(buyUnits, sellUnits);
    return {
      capacity, buyShort: Math.max(0, size - buyUnits), sellShort: Math.max(0, size - sellUnits),
      net: size <= capacity ? (bid - ask) * size - fees : null,
    };
  }
  if (typeof module === 'object' && module.exports) module.exports = {compare};
  if (typeof document === 'undefined') return;
  const form = document.getElementById('qdForm');
  if (!form) return;
  const inputs = fields.map(([id]) => document.getElementById(id));
  const status = document.getElementById('qdError'), result = document.getElementById('qdResult');
  const capacity = document.getElementById('qdCapacity'), net = document.getElementById('qdNet'), note = document.getElementById('qdNote');
  const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
  const count = n => n.toLocaleString('en-US');
  function update() {
    const r = compare(inputs.map(input => input.value));
    for (const input of inputs) {
      if (input.id === r.id) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
    if (r.id) {
      result.hidden = true;
      capacity.textContent = net.textContent = '—';
      note.textContent = '';
      status.hidden = false;
      status.textContent = r.message;
      return;
    }
    status.hidden = true;
    status.textContent = '';
    capacity.textContent = count(r.capacity) + (r.capacity === 1 ? ' token' : ' tokens');
    net.textContent = r.net === null ? 'Not modeled' : usd.format(r.net / 100);
    const short = [
      r.buyShort ? 'buy quote is short by ' + count(r.buyShort) : '',
      r.sellShort ? 'sell quote is short by ' + count(r.sellShort) : '',
    ].filter(Boolean);
    note.textContent = short.length
      ? 'The ' + short.join(' and the ') + '. No result for the full size at these prices.'
      : '(Sell price − buy price) × size − fees. A quote is not a guaranteed fill.';
    result.hidden = false;
  }
  form.addEventListener('input', update);
  form.addEventListener('submit', event => { event.preventDefault(); update(); });
  for (const button of form.querySelectorAll('[data-qd]')) {
    button.addEventListener('click', () => {
      button.dataset.qd.split(',').forEach((value, i) => { inputs[i].value = value; });
      update();
    });
  }
  update();
  form.hidden = false;
})();
