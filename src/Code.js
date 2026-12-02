const MAX_PER_RUN = 50;
const RECIPIENT_HEADERS = [
  'email', 'name', 'company', 'amount', 'due_date', 'attachment_ids', 'status', 'sent_at', 'error',
];
const LOG_HEADERS = ['time', 'action', 'sent', 'errors', 'details'];

/** @typedef {MailRow & {__row: number}} SheetRow */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Mailer')
    .addItem('Send pending emails', 'sendPending')
    .addItem('Send report now', 'sendReport')
    .addItem('Install daily report (9:00)', 'installTrigger')
    .addItem('Create demo sheets', 'setupDemo')
    .addToUi();
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @returns {SheetRow[]}
 */
function readRows_(sheet) {
  const [headers, ...values] = sheet.getDataRange().getDisplayValues();
  const dateColumn = headers.indexOf('due_date') + 1;
  const timezone = sheet.getParent().getSpreadsheetTimeZone();
  // Use native date cells for formatting. Text dates keep their displayed value.
  const dates = dateColumn && values.length
    ? sheet.getRange(2, dateColumn, values.length, 1).getValues()
    : [];

  return values.map((cells, index) => {
    const row = Object.create(null);
    headers.forEach((header, column) => {
      if (header) row[header] = cells[column];
    });
    const date = dates[index]?.[0];
    if (date instanceof Date) row.due_date = Utilities.formatDate(date, timezone, 'yyyy-MM-dd');
    row.__row = index + 2;
    return row;
  });
}

function sendPending() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    SpreadsheetApp.getUi().alert('Another run is in progress');
    return;
  }

  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const recipients = spreadsheet.getSheetByName('Recipients');
    const template = spreadsheet.getSheetByName('Template');
    const log = spreadsheet.getSheetByName('Log');
    if (!recipients || !template || !log) {
      throw new Error('Recipients, Template, and Log sheets are required.');
    }

    const rows = readRows_(recipients);
    const [headers] = recipients.getRange(1, 1, 1, recipients.getLastColumn()).getDisplayValues();
    const statusColumn = headers.indexOf('status') + 1;
    const sentAtColumn = headers.indexOf('sent_at') + 1;
    const errorColumn = headers.indexOf('error') + 1;
    if (!RECIPIENT_HEADERS.every(header => headers.includes(header))) {
      throw new Error('Recipients is missing one or more required headers.');
    }

    const [[subjectTemplate], [bodyTemplate]] = template.getRange('B1:B2').getDisplayValues();
    const quota = MailApp.getRemainingDailyQuota();
    const {toSend, skipped} = planSend(rows, quota, MAX_PER_RUN);
    let sent = 0;
    let errors = 0;

    for (const {index, reason} of skipped) {
      writeError_(recipients, rows[index].__row, statusColumn, errorColumn, reason);
      errors++;
    }

    for (const index of toSend) {
      const row = rows[index];
      try {
        const subject = renderTemplate(subjectTemplate, row);
        const body = renderTemplate(bodyTemplate, row);
        const attachments = parseAttachmentIds(row.attachment_ids)
          .map(id => DriveApp.getFileById(id).getBlob());
        MailApp.sendEmail({to: row.email, subject, body, attachments});
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        writeError_(recipients, row.__row, statusColumn, errorColumn, message);
        errors++;
        continue;
      }

      recipients.getRange(row.__row, statusColumn).setValue('SENT');
      recipients.getRange(row.__row, sentAtColumn).setValue(new Date());
      SpreadsheetApp.flush();
      sent++;
    }

    log.appendRow([new Date(), 'sendPending', sent, errors, `Starting mail quota: ${quota}`]);
    spreadsheet.toast(`${sent} sent, ${errors} errors`, 'Mailer');
  } finally {
    lock.releaseLock();
  }
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row
 * @param {number} statusColumn
 * @param {number} errorColumn
 * @param {string} message
 */
function writeError_(sheet, row, statusColumn, errorColumn, message) {
  const detail = message.slice(0, 200);
  sheet.getRange(row, statusColumn).setValue('ERROR');
  sheet.getRange(row, errorColumn).setValue(detail.startsWith('=') ? "'" + detail : detail);
  SpreadsheetApp.flush();
}

function sendReport() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const recipients = spreadsheet.getSheetByName('Recipients');
  const log = spreadsheet.getSheetByName('Log');
  if (!recipients || !log) throw new Error('Recipients and Log sheets are required.');

  const to = PropertiesService.getScriptProperties().getProperty('REPORT_TO')
    || Session.getEffectiveUser().getEmail();
  const reason = validateRow({email: to, name: 'Report'});
  if (reason) throw new Error('REPORT_TO must contain a valid email address.');

  const {subject, body} = buildReport(readRows_(recipients), new Date());
  try {
    MailApp.sendEmail({to, subject, body});
  } catch (error) {
    log.appendRow([new Date(), 'sendReport', 0, 1, 'Report email failed']);
    throw error;
  }
  log.appendRow([new Date(), 'sendReport', 1, 0, 'Report emailed']);
}

function installTrigger() {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === 'sendReport') ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger('sendReport').timeBased().everyDays(1).atHour(9).create();
  SpreadsheetApp.getActiveSpreadsheet().toast('Daily report installed for 9:00', 'Mailer');
}

function setupDemo() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const owner = Session.getEffectiveUser().getEmail();
  // Demo rows go to plus-aliases of the owner, so every test email lands in the owner's inbox.
  const [local, domain] = owner.split('@');
  const alias = tag => `${local}+${tag}@${domain}`;
  writeDemoSheet_(spreadsheet, 'Recipients', [
    RECIPIENT_HEADERS,
    [owner, 'Alex', 'North Studio', '1200.50', '2027-01-15', '', '', '', ''],
    [alias('morgan'), 'Morgan', 'River Books', '450.00', '2027-01-20', '', '', '', ''],
    [alias('casey'), 'Casey', 'Harbor Design', '275.00', '2027-01-22', '', '', '', ''],
    ['not-an-email', 'Taylor', 'Oak Works', '300.00', '2027-01-25', '', '', '', ''],
    [alias('jordan'), 'Jordan', 'Elm Market', '180.00', '2027-01-28', '', 'SKIP', '', ''],
  ], [220, 110, 150, 100, 115, 240, 90, 160, 300]);
  spreadsheet.getSheetByName('Recipients').getRange('D2:D').setNumberFormat('0.00');
  writeDemoSheet_(spreadsheet, 'Template', [
    ['subject', 'Invoice reminder for {{company}}'],
    ['body', 'Hi {{name}},\n\nThis is a friendly reminder that the invoice for {{company}} is due on {{due_date}}. The amount due is {{amount}}.\n\nThank you,\nAccounts team'],
  ], [100, 500]);
  writeDemoSheet_(spreadsheet, 'Log', [LOG_HEADERS], [160, 140, 90, 90, 300]);
  spreadsheet.toast('Demo sheets created', 'Mailer');
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 * @param {string} name
 * @param {string[][]} values
 * @param {number[]} widths
 */
function writeDemoSheet_(spreadsheet, name, values, widths) {
  const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  sheet.clear();
  sheet.getRange(1, 1, values.length, values[0].length).setValues(values);
  sheet.getRange(1, 1, 1, values[0].length).setFontWeight('bold');
  sheet.setFrozenRows(1);
  widths.forEach((width, index) => sheet.setColumnWidth(index + 1, width));
}
