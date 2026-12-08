(function () {
  'use strict';
  const id = name => document.getElementById(name);
  const form = id('currency-offer-form');
  if (!form || !window.Decimal) return;
  const Decimal = window.Decimal.clone({ precision: 60 });
  const amount = id('amount');
  const from = id('fromCurrency');
  const to = id('toCurrency');
  const fields = ['offer-a-rate','offer-a-fee','offer-b-rate','offer-b-fee'].map(id);
  const target = id('currency-target');
  const targetLabel = id('currency-target-label');
  const targetButton = id('currency-target-run');
  const targetStatus = id('currency-target-status');
  const targetResults = id('currency-target-results');
  const targetBudget = [id('currency-target-a'),id('currency-target-b')];
  const pairFields = target ? [...fields,target] : fields;
  const basis = id('currency-offer-basis');
  const status = id('currency-offer-status');
  const results = id('currency-offer-results');
  const net = [id('offer-a-net'),id('offer-b-net')];
  const switchRow = id('currency-offer-switch-row');
  const switchText = id('currency-offer-switch');
  const maximum = new Decimal('1000000000');

  const currentPair = () => from.value + '/' + to.value;
  let pair = currentPair();
  const draftsByPair = new Map();
  let targetSnapshot = '';
  const targetInputs = () => JSON.stringify(pairFields.map(field => field.value.trim()));
  function showBasis() {
    basis.textContent = from.value && to.value
      ? `Rates in ${to.value} per 1 ${from.value}. Fees in ${from.value}.`
      : 'Choose the sending and receiving currencies above.';
    if (targetLabel) targetLabel.textContent = 'Amount to receive' + (to.value ? ` (${to.value})` : '');
  }
  function clear(message = '') {
    results.hidden = true;
    net.forEach(el => { el.textContent = ''; });
    if (switchRow && switchText) {
      switchRow.hidden = true;
      switchText.textContent = '';
    }
    status.textContent = message;
  }
  function clearTarget(message = '') {
    if (!targetResults) return;
    targetResults.hidden = true;
    targetSnapshot = '';
    targetBudget.forEach(el => { el.textContent = ''; });
    targetStatus.textContent = message;
  }
  function updatePair() {
    if (pair === currentPair()) return false;
    const draft = pairFields.map(field => field.value);
    if (draft.some(value => value.trim())) draftsByPair.set(pair,draft);
    else draftsByPair.delete(pair);
    pair = currentPair();
    const recalled = draftsByPair.get(pair);
    pairFields.forEach((field,index) => { field.value = recalled?.[index] ?? ''; });
    showBasis();
    clearTarget();
    clear(recalled
      ? 'Currency pair changed. Review the restored offers before comparing.'
      : 'Currency pair changed. Enter both offers in the new currencies.');
    return true;
  }
  function parse(input, allowZero = false) {
    const raw = input.value.trim();
    if (!/^(?:\d{1,10}(?:\.\d{0,8})?|\.\d{1,8})$/.test(raw)) return null;
    const number = new Decimal(raw);
    return number.lte(maximum) && (allowZero || number.gt(0)) ? number : null;
  }
  function format(value, currency) {
    return `${value.toFixed(Math.max(2, value.decimalPlaces()))} ${currency}`;
  }
  function showSwitch(rateA, feeA, rateB, feeB) {
    if (!switchRow || !switchText) return;
    if (rateA.eq(rateB) && feeA.eq(feeB)) {
      switchText.textContent = 'Always tied within the valid budget range with these rates and fees.';
    } else {
      const aWinsAbove = rateA.gt(rateB);
      const highRate = aWinsAbove ? rateA : rateB, lowRate = aWinsAbove ? rateB : rateA;
      const highFee = aWinsAbove ? feeA : feeB, lowFee = aWinsAbove ? feeB : feeA;
      const numerator = highRate.times(highFee).minus(lowRate.times(lowFee));
      const denominator = highRate.minus(lowRate);
      // Both offers must be valid on either side; check boundaries before rounding the quotient.
      if (denominator.isZero() || numerator.lte(Decimal.max(feeA, feeB).times(denominator)) ||
          numerator.gte(maximum.times(denominator))) {
        switchText.textContent = 'The better offer does not switch within the valid budget range.';
      } else {
        const rounded = numerator.div(denominator).toDecimalPlaces(8);
        const approximate = !rounded.times(denominator).eq(numerator);
        const above = aWinsAbove ? 'A' : 'B', below = aWinsAbove ? 'B' : 'A';
        switchText.textContent = `${approximate ? 'About ' : ''}${format(rounded,from.value)}. With these rates and fees, ` +
          `Offer ${below} delivers more below the break-even point and Offer ${above} delivers more above it.`;
      }
    }
    switchRow.hidden = false;
  }
  function compareTarget() {
    if (updatePair()) return;
    if (!/^[A-Z]{3}$/.test(from.value) || !/^[A-Z]{3}$/.test(to.value) || from.value === to.value)
      return clearTarget('Choose two different currencies above.');
    const ratesAndFees = fields.map((field,i) => parse(field,i%2===1));
    const desired = parse(target);
    if (!desired || ratesAndFees.some(value => !value)) {
      return clearTarget('Enter a positive receiving target and both rates. Fees can be 0. Use plain numbers up to 1 billion and 8 decimal places.');
    }
    const [rateA,feeA,rateB,feeB] = ratesAndFees;
    const required = (rate,fee) => {
      const budget = desired.div(rate).plus(fee).toDecimalPlaces(8,Decimal.ROUND_CEIL);
      return budget.lte(maximum) ? budget : null;
    };
    const a = required(rateA,feeA), b = required(rateB,feeB);
    if (!a && !b) return clearTarget('Both required budgets exceed the calculator’s 1 billion limit.');
    targetBudget.forEach((el,i) => { const value = i === 0 ? a : b; el.textContent = value ? format(value,from.value) : 'Above the calculator limit'; });
    targetSnapshot = targetInputs();
    targetResults.hidden = false;
    const difference = a && b ? a.minus(b) : null;
    targetStatus.textContent = !difference ? `To receive ${format(desired,to.value)}, one offer exceeds the calculator limit.`
      : difference.isZero() ? `Both offers require the same modeled budget to receive ${format(desired,to.value)}.`
      : `To receive ${format(desired,to.value)}, Offer ${difference.gt(0) ? 'B' : 'A'} requires ${format(difference.abs(),from.value)} less in this model.`;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (updatePair()) return;
    if (!/^[A-Z]{3}$/.test(from.value) || !/^[A-Z]{3}$/.test(to.value) || from.value === to.value) {
      return clear('Choose two different currencies above.');
    }
    const budget = parse(amount);
    const [rateA,feeA,rateB,feeB] = fields.map((field,i) => parse(field,i%2===1));
    if (!budget || !rateA || !feeA || !rateB || !feeB) {
      return clear('Enter a positive budget and rates, and enter fees of 0 or more. Use plain numbers up to 1 billion and 8 decimal places.');
    }
    if (feeA.gte(budget) || feeB.gte(budget)) {
      return clear('Each fee must be less than your total budget.');
    }
    const a = budget.minus(feeA).times(rateA);
    const b = budget.minus(feeB).times(rateB);
    net[0].textContent = format(a,to.value);
    net[1].textContent = format(b,to.value);
    const difference = a.minus(b);
    status.textContent = difference.isZero() ? 'Both offers deliver the same amount.'
      : `Offer ${difference.gt(0) ? 'A' : 'B'} delivers ${format(difference.abs(),to.value)} more in this model.`;
    showSwitch(rateA,feeA,rateB,feeB);
    results.hidden = false;
  });
  for (const input of [amount,...fields]) {
    const edit = () => { if (!results.hidden) clear('Inputs changed. Compare offers again.'); };
    input.addEventListener('input',edit);
    input.addEventListener('change',edit);
  }
  if (targetButton && target) {
    for (const field of [...fields,target]) for (const action of ['input','change']) {
      field.addEventListener(action,() => {
        if (!targetResults.hidden && targetSnapshot !== targetInputs()) clearTarget('Inputs changed. Compare required budgets again.');
      });
    }
    targetButton.addEventListener('click',compareTarget);
    target.addEventListener('keydown',event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); compareTarget(); }
    });
    id('currency-target-fields').disabled = false;
  }
  [from,to].forEach(select => select.addEventListener('change',updatePair));
  id('swapBtn').addEventListener('click',updatePair);
  id('clearBtn').addEventListener('click',() => { clear();clearTarget();updatePair(); });
  showBasis();
  ['currency-offer-a','currency-offer-b','currency-offer-run'].forEach(name => { id(name).disabled = false; });
})();
