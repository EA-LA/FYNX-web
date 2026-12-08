(function () {
  'use strict';
  const byId = id => document.getElementById(id);
  const form = byId('riskRewardCostForm');
  if (!form || !window.Decimal) return;

  const Decimal = window.Decimal.clone({ precision: 36 });
  const button = byId('compareRiskRewardCosts');
  const costField = byId('roundTripUnitCost');
  const prices = ['entry', 'sl', 'tp'].map(byId);
  const status = byId('riskRewardCostStatus');
  const results = byId('riskRewardCostResults');
  const expectancyRow = byId('netCostExpectancyRow');
  const expectancy = byId('netCostExpectancy');
  const priceGoalRow = byId('netCostTargetRow');
  const priceGoal = byId('netCostTarget');
  const winRateField = byId('winRate');
  const canShowExpectancy = Boolean(expectancyRow && expectancy && winRateField);
  const metrics = ['netStopLoss', 'netTargetResult', 'netCostRatio', 'netCostBreakEven'].map(byId);
  const maximum = new Decimal('1000000000000');

  function read(input) {
    const raw = window.FynxDecimalInput.normalize(input);
    if (raw === null || raw.length > 32 || !/^\+?(?:\d+(?:\.\d{0,12})?|\.\d{1,12})$/.test(raw)) return null;
    const value = new Decimal(raw);
    return value.lte(maximum) ? value : null;
  }

  function invalidate(message = '') {
    results.hidden = true;
    metrics.forEach(metric => { metric.textContent = ''; });
    if (canShowExpectancy) {
      expectancyRow.hidden = true;
      expectancy.textContent = '';
    }
    clearPriceGoal();
    status.textContent = message;
  }

  function clearPriceGoal() {
    if (!priceGoalRow || !priceGoal) return;
    priceGoalRow.hidden = true;
    priceGoal.textContent = '';
  }

  function showPriceGoal(entry, long, grossLoss, cost, probability) {
    if (!priceGoalRow || !priceGoal) return;
    // Solve p × reward − (1 − p) × loss − cost = 0. Round outward so
    // the displayed price doesn't fall short on the calculator's grid.
    const reward = grossLoss.times(new Decimal(1).minus(probability)).plus(cost).div(probability);
    const target = (long ? entry.plus(reward) : entry.minus(reward))
      .toDecimalPlaces(12, long ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR);
    priceGoalRow.hidden = false;
    if (!target.gt(0) || target.gt(maximum)) {
      priceGoal.textContent = 'No qualifying ' + (long ? 'long' : 'short') +
        ' target within the supported positive price range.';
      return;
    }
    priceGoal.textContent = amount(target) + (long ? ' or higher' : ' or lower') +
      ' at this win rate, stop and cost. Assumes the win rate stays fixed as the target changes.';
  }

  function percentage(value) {
    if (value.gt(0) && value.lt('0.005')) return 'less than 0.01%';
    if (value.lt(100) && value.gte('99.995')) return 'just under 100%';
    return value.toFixed(2) + '%';
  }

  function ratio(value) {
    return value.gt(0) && value.lt('0.005') ? 'less than 0.01 : 1' : value.toFixed(2) + ' : 1';
  }

  function amount(value) {
    return value.toFixed(Math.max(2, value.decimalPlaces()));
  }

  function showExpectancy(entry, long, grossLoss, grossReward, cost) {
    clearPriceGoal();
    if (!canShowExpectancy) return;
    const raw = winRateField.value.trim();
    expectancyRow.hidden = !raw;
    if (!raw) {
      expectancy.textContent = '';
      return;
    }
    const winRate = read(raw.replace(/%$/, '').trim());
    if (!winRate?.gt(0) || !winRate.lt(100)) {
      expectancy.textContent = 'Not calculated. Use a win rate above 0% and below 100%, or leave it blank.';
      return;
    }
    const probability = winRate.div(100);
    showPriceGoal(entry, long, grossLoss, cost, probability);
    const before = grossReward.times(probability).minus(grossLoss.times(new Decimal(1).minus(probability)));
    const after = before.minus(cost);
    const signed = value => (value.gt(0) ? '+' : '') + amount(value);
    expectancy.textContent = `${signed(before)} before → ${signed(after)} after costs at a ${winRate.toFixed()}% win rate.`;
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const [entry, stop, target] = prices.map(field => read(field.value));
    const cost = read(costField.value);
    if (!entry?.gt(0) || !stop?.gt(0) || !target?.gt(0) ||
        !((stop.lt(entry) && target.gt(entry)) || (stop.gt(entry) && target.lt(entry)))) {
      invalidate('Enter positive prices up to 1 trillion (at most 12 decimal places) with the stop and target on opposite sides of entry.');
      return;
    }
    if (cost === null) {
      invalidate('Enter a cost from 0 to 1 trillion, using at most 12 decimal places.');
      return;
    }

    const grossLoss = entry.minus(stop).abs();
    const grossReward = target.minus(entry).abs();
    const netLoss = grossLoss.plus(cost);
    const netReward = grossReward.minus(cost);
    const totalRange = grossLoss.plus(grossReward);
    const grossRate = percentage(grossLoss.times(100).div(totalRange));
    metrics[0].textContent = amount(netLoss);
    metrics[1].textContent = amount(netReward);
    metrics[2].textContent = netReward.gt(0)
      ? `${ratio(grossReward.div(grossLoss))} before → ${ratio(netReward.div(netLoss))} after`
      : `${ratio(grossReward.div(grossLoss))} before → No positive reward after costs`;
    metrics[3].textContent = netReward.lt(0)
      ? `${grossRate} before → Not possible after costs`
      : `${grossRate} before → ${percentage(netLoss.times(100).div(totalRange))} after`;
    showExpectancy(entry, target.gt(entry), grossLoss, grossReward, cost);
    status.textContent = netReward.lt(0) ? 'Even the target would produce a loss after costs.'
      : netReward.isZero() ? 'The target only covers costs. You would need a 100% win rate to break even in this model.'
        : 'After-cost comparison for the current inputs.';
    results.hidden = false;
  });

  [...prices, costField, ...(canShowExpectancy ? [winRateField] : [])].forEach(input => {
    const onEdit = () => {
      if (!results.hidden || status.textContent) invalidate('Inputs changed. Compare again to see current results.');
    };
    input.addEventListener('input', onEdit);
    input.addEventListener('change', onEdit);
  });
  byId('clearBtn').addEventListener('click', () => {
    costField.value = '0';
    invalidate();
  });
  button.disabled = false;
})();
