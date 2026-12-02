/** @typedef {Object<string, string>} MailRow */

/**
 * @param {string} tpl
 * @param {MailRow} row
 * @returns {string}
 */
function renderTemplate(tpl, row) {
  return tpl.replace(/{{\s*([^{}]*?)\s*}}/g, (_, key) => {
    if (!Object.prototype.hasOwnProperty.call(row, key)) {
      throw new Error(`unknown placeholder: ${key}`);
    }
    return row[key];
  });
}

/**
 * @param {MailRow} row
 * @returns {string|null}
 */
function validateRow(row) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return 'invalid email';
  if (!row.name || !row.name.trim()) return 'name is required';
  return null;
}

/**
 * @param {string} s
 * @returns {string[]}
 */
function parseAttachmentIds(s) {
  const ids = s.split(/[,\s]+/).map(id => id.trim()).filter(Boolean);
  for (const id of ids) {
    if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new Error(`bad attachment id: ${id}`);
  }
  return ids;
}

/**
 * @param {MailRow[]} rows
 * @param {number} quotaLeft
 * @param {number} maxPerRun
 * @returns {{toSend: number[], skipped: {index: number, reason: string}[]}}
 */
function planSend(rows, quotaLeft, maxPerRun) {
  const limit = Math.min(quotaLeft, maxPerRun);
  const toSend = [];
  const skipped = [];

  rows.forEach((row, index) => {
    if (row.status) return;
    const reason = validateRow(row);
    if (reason) {
      skipped.push({index, reason});
    } else if (toSend.length < limit) {
      toSend.push(index);
    }
  });

  return {toSend, skipped};
}

/**
 * @param {MailRow[]} rows
 * @param {Date} now
 * @returns {{subject: string, body: string}}
 */
function buildReport(rows, now) {
  const counts = {pending: 0, SENT: 0, ERROR: 0, SKIP: 0};
  const errors = [];
  let pendingAmount = 0;

  for (const row of rows) {
    if (!row.status) {
      counts.pending++;
      const amount = Number(row.amount);
      if (!Number.isNaN(amount)) pendingAmount += amount;
    } else if (row.status === 'SENT' || row.status === 'ERROR' || row.status === 'SKIP') {
      counts[row.status]++;
    }
    if (row.status === 'ERROR' && errors.length < 10) {
      errors.push(`${row.email} — ${row.error}`);
    }
  }

  const date = now.toISOString().slice(0, 10);
  const subject = `Mailing report ${date}: ${counts.SENT} sent, ${counts.ERROR} errors, ${counts.pending} pending`;
  const lines = [
    `Pending: ${counts.pending}`,
    `Sent: ${counts.SENT}`,
    `Errors: ${counts.ERROR}`,
    `Skipped: ${counts.SKIP}`,
    `Pending amount: ${pendingAmount}`,
  ];
  if (errors.length) lines.push('', 'Error rows:', ...errors);
  return {subject, body: lines.join('\n')};
}

if (typeof module !== 'undefined') module.exports = { renderTemplate, validateRow, planSend, buildReport, parseAttachmentIds };
