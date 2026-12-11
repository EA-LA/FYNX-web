const assert=require('node:assert/strict'),{evaluate,evaluateExact}=require('../assets/js/basic-calculator.js');
for(const [expression,result] of [['2+3*4',14],['(2+3)*4',20],['200×5%',10],['200×(1+5%)',210],['200+5%',210],['200-5%',190],['200÷5%',4000],['5%',.05],['50+10%+10%',60.5],['100-100%',0],['200+(5%)',200.05],['-5+2',-3],['2*-3',-6],['.1+.2',.3],['1e-7*100',.00001],['-(2+3)%',-.05],['0/-1',0]])assert.equal(evaluate(expression),result,expression);
for(const expression of ['1/0','0/0','1+','(1+2','2(3)','alert(1)','1e309','1e308*10','2**3','2;3','', '1'.repeat(201)])assert.throws(()=>evaluate(expression),expression);
// Exact decimal arithmetic: large integers and decimals keep every digit.
for(const [expression,text] of [['99999999999999999+1','100000000000000000'],['123456789012345678×1000','123456789012345678000'],['12345678901234567890123×2','24691357802469135780246'],['.1+.2','0.3'],['0.000000000000000001*3','0.000000000000000003'],['1/3','0.33333333333333'],['2/3','0.66666666666667'],['1/7*7','1'],['1e308','1e+308']])assert.equal(evaluateExact(expression),text,expression);
console.log('Basic calculator: precedence, percent convention (a ± b% of a), exact large numbers, decimals, signs, parentheses and invalid input passed.');

// Scientific notation must not pass through Number, which distorts subnormal values
// and rounds nonzero results below the binary64 range to zero.
for (const [expression, expected] of [
  ['1e-160*1e-160', '1e-320'],
  ['1e-308*1e-308', '1e-616'],
  ['-1e-308/1e308', '-1e-616'],
  ['1e-308/3', '3.3333333333333e-309'],
  ['1e308', '1e+308'],
  ['1e-25*1e-25', '1e-50'],
  ['99999999999999999999999999999999999999999', '1e+41']
]) assert.equal(evaluateExact(expression), expected, expression);

// The examples served on the public route must match the standalone keypad's actual output.
;(async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { JSDOM } = require('jsdom');
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'tools/basic-calculator.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/tools/basic-calculator.html', runScripts: 'outside-only' });
  try {
    const { window } = dom;
    window.eval(fs.readFileSync(path.join(root, 'assets/js/basic-calculator.js'), 'utf8'));
    const page = window.document;
    const keypad = page.querySelector('[data-basic-calculator]');
    const display = keypad.querySelector('[data-calc-display]');
    const examples = page.querySelector('.tool-example p').textContent;
    const examplesShown = [...examples.matchAll(/(\d+\s*[+−×]\s*(?:\(\d+\s*\+\s*\d+%\)|\(\d+%\)|\d+%))\s*(?:=|adds 0\.05 and gives)\s*([0-9.]+)/g)];
    assert.ok(examplesShown.length >= 2, 'the public worked example shows concrete percentage calculations');
    keypad.focus();
    const key = input => window.document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: input, bubbles: true, cancelable: true })
    );
    for (const [, expression, shownResult] of examplesShown) {
      key('Escape');
      for (const char of expression.replace(/\s/g, '').replace('−', '-').replace('×', '*')) key(char);
      key('Enter');
      assert.equal(display.textContent, shownResult.replace(/\.$/, ''), `Public worked example: ${expression}`);
    }
    assert.match(examples, /200 \+ 5% = 210/);
    assert.match(examples, /200 \+ \(5%\) = 200\.05/);
    const mainCopy = page.querySelector('.tool-profile-hero > div').textContent;
    assert.match(mainCopy, /increase or decrease the running total/);
    const limitCopy = page.querySelector('.tool-explainer details').textContent;
    assert.match(limitCopy, /Repeating decimals are rounded to 14 significant digits/);
    assert.match(limitCopy, /Very long results may use rounded scientific notation/);
    const copy = keypad.querySelector('[data-calc-copy]');
    const status = keypad.querySelector('[data-calc-copy-status]');
    let copied = [];
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {
      writeText: async value => { copied.push(value); }
    } });
    key('Escape');
    assert.equal(copy.disabled, true);
    for (const char of '99999999999999999+1') key(char);
    assert.equal(copy.disabled, true, 'unfinished expression is not copyable');
    key('Enter');
    assert.equal(copy.disabled, false);
    copy.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(copied, ['100000000000000000']);
    assert.equal(status.textContent, 'Result copied.');
    key('Escape');
    assert.equal(status.textContent, '');
    for (const char of '1/0') key(char);
    key('Enter');
    assert.equal(copy.disabled, true, 'errors cannot be copied');
    key('Escape');
    key('0'); key('Enter');
    window.navigator.clipboard.writeText = async () => { throw Error('denied'); };
    copy.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(status.textContent, /Could not copy/);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: undefined });
    copy.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(status.textContent, /Could not copy/, 'unavailable clipboard gives manual fallback');
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {} });
    let resolveCopy;
    window.navigator.clipboard.writeText = () => new Promise(resolve => { resolveCopy = resolve; });
    copy.click();
    key('Escape');
    resolveCopy();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(status.textContent, '', 'late clipboard response cannot describe a new expression');
    assert.equal(copy.disabled, true);

    // Paste is local to the calculator, replaces the entry, and still requires Equals.
    function paste(value, target = keypad) {
      const event = new window.Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: { getData: type => type === 'text/plain' ? value : '' } });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    }
    assert.equal(paste('200 + 5%'), true);
    assert.equal(display.textContent, '200+5%');
    assert.equal(copy.disabled, true);
    key('Enter');
    assert.equal(display.textContent, '210');
    assert.equal(copy.disabled, false);
    for (const invalid of ['1 250', '1,250', 'USD 5', '2\n3', '1e +2', '1e+ 2', '1'.repeat(201), 'alert(1)', '5\t6']) {
      assert.equal(paste(invalid), true);
      assert.equal(display.textContent, '210', invalid);
      assert.equal(copy.disabled, false);
    }
    assert.equal(paste('  1e-3 × 2 '), true);
    assert.equal(display.textContent, '1e-3×2');
    key('Enter');
    assert.equal(display.textContent, '0.002');
    const editable = page.createElement('input');
    keypad.append(editable);
    assert.equal(paste('12', editable), false);
    assert.equal(paste('12', page.body), false);
    assert.equal(display.textContent, '0.002');
    assert.equal(paste(' '), false);
    key('Escape');
    assert.equal(display.textContent, '0');

    // Browser zoom, editing shortcuts and composition must not mutate the calculator.
    keypad.focus();
    key('2');
    function shortcut(input, options = {}, target = keypad, handled = false) {
      const event = new window.KeyboardEvent('keydown', { key: input, bubbles: true, cancelable: true, ...options });
      if (handled) event.preventDefault();
      target.dispatchEvent(event);
      assert.equal(event.defaultPrevented, handled, input + ' shortcut must retain default behavior');
      assert.equal(display.textContent, '2', input + ' must not change the calculation');
    }
    shortcut('0', { ctrlKey: true });
    shortcut('-', { metaKey: true });
    shortcut('Backspace', { ctrlKey: true });
    shortcut('Backspace', { altKey: true });
    shortcut('3', { isComposing: true });
    shortcut('4', {}, editable);
    shortcut('5', {}, keypad, true);
    key('Escape');
    key('2');
    keypad.dispatchEvent(new window.KeyboardEvent('keydown', { key: '+', shiftKey: true, bubbles: true, cancelable: true }));
    key('3'); key('Enter');
    assert.equal(display.textContent, '5', 'shifted arithmetic operators still work');

    const historyPanel = keypad.querySelector('[data-calc-history]');
    const rows = () => [...historyPanel.querySelectorAll('li p')].map(x => x.textContent);
    const clearHistory = historyPanel.querySelector('[data-calc-history-clear]');
    assert.equal(historyPanel.hidden, false);
    clearHistory.click();
    assert.equal(page.activeElement, historyPanel.querySelector('summary'));
    keypad.focus();
    for (let i=1;i<=6;i++){
      key('Escape'); for(const c of String(i)+'+1')key(c); key('Enter');
    }
    assert.deepEqual(rows(), ['6+1 = 7','5+1 = 6','4+1 = 5','3+1 = 4','2+1 = 3']);
    key('Enter');
    assert.equal(rows().length,5,'repeated Equals does not add an entry');
    key('Escape'); for(const c of '2+1')key(c); key('Enter');
    assert.deepEqual(rows(), ['2+1 = 3','6+1 = 7','5+1 = 6','4+1 = 5','3+1 = 4']);
    key('Escape'); for(const c of '1/0')key(c);key('Enter');
    assert.equal(rows().length,5,'invalid expression never enters history');
    historyPanel.open=true;
    historyPanel.querySelector('li:nth-child(2) button').click();
    assert.equal(page.activeElement,keypad);
    assert.equal(display.textContent,'7');
    assert.equal(copy.disabled,false);
    key('*');key('2');key('Enter');
    assert.equal(display.textContent,'14');
    assert.equal(rows()[0],'7×2 = 14');
    historyPanel.querySelector('summary').focus();
    const native = new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
    historyPanel.querySelector('summary').dispatchEvent(native);
    assert.equal(native.defaultPrevented,false,'history summary keeps native keyboard behavior');
    const storageBefore=[window.localStorage.length,window.sessionStorage.length];
    clearHistory.click();
    assert.deepEqual(rows(),[]);
    assert.equal(display.textContent,'14','clear history leaves the calculator result alone');
    assert.equal(clearHistory.disabled,true);
    assert.equal(historyPanel.querySelector('[role=status]').textContent,'Calculation history cleared.');
    assert.deepEqual([window.localStorage.length,window.sessionStorage.length],storageBefore);
    const embedded = new JSDOM(fs.readFileSync(path.join(root,'calculator.html'),'utf8'),{runScripts:'outside-only'});
    try {
      embedded.window.eval(fs.readFileSync(path.join(root,'assets/js/basic-calculator.js'),'utf8'));
      const calc=embedded.window.document.querySelector('[data-basic-calculator]');
      assert.equal(calc.querySelector('[data-calc-history]'),null);
      assert.ok(calc.querySelector('[data-calc-grid] button'));
    } finally { embedded.window.close(); }
  } finally {
    dom.window.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
