const html = require('node:fs').readFileSync('index.html', 'utf8');
const code = Array.from(html.matchAll(/<script type="text\/ll-locked">([\s\S]*?)<\/script>/g)).find(
  (match) => match[1].includes('function renderSales()'),
)[1];
const select = (selector) => document.querySelector(selector);
function start(rows) {
  document.body.innerHTML = html
    .split('<body class="llCRM">')[1]
    .split('<script type="text/ll-locked"')[0];
  for (const page of ['today', 'gmail']) {
    select('.nav').insertAdjacentHTML(
      'beforeend',
      '<a data-page="' +
        page +
        '"><span class="nav-icon"></span><span class="nav-label"></span></a>',
    );
  }
  select('.sidebar').insertAdjacentHTML('beforeend', '<button id="navWorkspace"></button>');
  window.renderDashboardOverview = jest.fn();
  const deps = {
    data: rows,
    leadFlow: (d) => d || 'Unclassified',
    moneyValue: (r) => Number(r.dealValue) || 0,
    needsFollowup: (r) => !!r.due,
    leadScore: () => 0,
    activities: {},
    CONTACTED_STATUSES: [],
    escapeHtml: (s) => s.replaceAll('<', '&lt;'),
    daysSince: (d) => Number(d),
  };
  new Function(...Object.keys(deps), code)(...Object.values(deps));
}
const metric = (key) => select('.sd-' + key + ' strong').textContent;
test('reports zero totals and useful empty states without sample data', () => {
  start([]);
  expect(metric('money')).toBe('$0');
  expect(metric('people')).toBe('0');
  expect(select('.sd-empty').textContent).toContain('caught up');
  expect(select('.sd-plot').innerHTML).not.toContain('NaN');
});
test('separates pipeline value, won value and filtered lead counts', () => {
  start([
    { id: 1, direction: 'Inbound', status: 'Interested', dealValue: '400' },
    { id: 2, direction: 'Outbound', status: 'Converted', dealValue: '125' },
    { id: 3, status: 'New', dealValue: '800' },
    { id: 4, status: 'Not Interested', dealValue: '500' },
  ]);
  expect(metric('pipeline')).toBe('$400');
  expect(metric('money')).toBe('$125');
  select('[data-dir="Inbound"]').click();
  expect(metric('people')).toBe('1');
  expect(metric('money')).toBe('$0');
  select('[data-dir="Unclassified"]').click();
  expect(metric('people')).toBe('2');
  expect(metric('pipeline')).toBe('$0');
});
test('lists overdue leads first and renders names as text', () => {
  start([
    { id: 1, name: 'Today', status: 'Replied', due: true, nextFollowup: '0' },
    { id: 2, name: '<b>Example</b>', status: 'Contacted', due: true, nextFollowup: '4' },
  ]);
  expect(metric('clock')).toBe('2');
  expect(select('.sd-row b').textContent).toBe('<b>Example</b>');
  select('[data-queue="Overdue"]').click();
  expect(document.querySelectorAll('.sd-row')).toHaveLength(1);
  expect(select('.sd-row em').textContent).toBe('4d overdue');
});
