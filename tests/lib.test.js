const test = require('node:test');
const assert = require('node:assert/strict');
const {renderTemplate, validateRow, planSend, buildReport, parseAttachmentIds} = require('../src/lib.js');

test('renderTemplate replaces placeholders with optional spaces', () => {
  const row = {name: 'Alex', company: 'North Studio'};
  assert.equal(renderTemplate('Hi {{ name }}, invoice for {{company}}.', row),
    'Hi Alex, invoice for North Studio.');
});

test('renderTemplate throws for missing keys, including inherited keys', () => {
  assert.throws(() => renderTemplate('{{ missing }}', {}), {message: 'unknown placeholder: missing'});
  assert.throws(() => renderTemplate('{{toString}}', {}), {message: 'unknown placeholder: toString'});
});

test('validateRow requires a valid email and a non-blank name', () => {
  assert.equal(validateRow({email: 'alex@example.com', name: 'Alex'}), null);
  for (const email of ['', 'not-an-email', 'alex@localhost', 'alex @example.com', 'a@b@example.com']) {
    assert.equal(validateRow({email, name: 'Alex'}), 'invalid email');
  }
  assert.equal(validateRow({email: 'alex@example.com', name: ''}), 'name is required');
  assert.equal(validateRow({email: 'alex@example.com', name: '  '}), 'name is required');
});

test('parseAttachmentIds accepts comma and whitespace separators', () => {
  const ids = ['abcdefghijklmnopqrst', 'ABCDEFGHIJKLMNOPQ-__', '12345678901234567890'];
  assert.deepEqual(parseAttachmentIds(` ${ids[0]}, ,${ids[1]}\n\t${ids[2]} `), ids);
  assert.deepEqual(parseAttachmentIds(''), []);
  assert.deepEqual(parseAttachmentIds(' , \t , '), []);
});

test('parseAttachmentIds rejects short IDs and IDs with unsupported characters', () => {
  assert.throws(() => parseAttachmentIds('abcdefghijklmnopqrst,bad'), {message: 'bad attachment id: bad'});
  assert.throws(() => parseAttachmentIds('abcdefghijklmnopqrst/'), {
    message: 'bad attachment id: abcdefghijklmnopqrst/',
  });
});

test('planSend ignores non-pending statuses and records invalid rows beyond the cap', () => {
  const valid = {email: 'alex@example.com', name: 'Alex', status: ''};
  const rows = [
    {status: 'SENT'},
    valid,
    {status: 'ERROR'},
    {email: 'not-an-email', status: ''},
    {status: 'SKIP'},
    valid,
    {...valid, name: ''},
  ];
  const skipped = [
    {index: 3, reason: 'invalid email'},
    {index: 6, reason: 'name is required'},
  ];
  assert.deepEqual(planSend(rows, 10, 10), {toSend: [1, 5], skipped});
  assert.deepEqual(planSend(rows, 1, 10), {toSend: [1], skipped});
  assert.deepEqual(planSend(rows, 10, 1), {toSend: [1], skipped});
  assert.deepEqual(planSend(rows, 0, 10), {toSend: [], skipped});
});

test('buildReport counts statuses and sums numeric pending amounts', () => {
  const rows = [
    {status: '', amount: '1200.50'},
    {status: '', amount: '20.50'},
    {status: '', amount: 'unknown'},
    {status: 'SENT', amount: '500'},
    {status: 'SKIP', amount: '200'},
    {status: 'ERROR', email: 'bad-email', error: 'invalid email', amount: '400'},
  ];
  const report = buildReport(rows, new Date('2026-12-02T09:00:00Z'));
  assert.equal(report.subject, 'Mailing report 2026-12-02: 1 sent, 1 errors, 3 pending');
  assert.deepEqual(report.body.split('\n'), [
    'Pending: 3', 'Sent: 1', 'Errors: 1', 'Skipped: 1', 'Pending amount: 1221',
    '', 'Error rows:', 'bad-email — invalid email',
  ]);
});

test('buildReport counts all errors and lists at most ten', () => {
  const rows = Array.from({length: 11}, (_, index) => ({
    status: 'ERROR',
    email: `row${index + 1}@example.com`,
    error: 'send failed',
  }));
  const report = buildReport(rows, new Date('2026-12-02T00:00:00Z'));
  assert.equal(report.subject, 'Mailing report 2026-12-02: 0 sent, 11 errors, 0 pending');
  assert.equal(report.body.split('\n').filter(line => line.endsWith(' — send failed')).length, 10);
  assert.match(report.body, /row10@example\.com — send failed/);
  assert.doesNotMatch(report.body, /row11@example\.com/);
});
