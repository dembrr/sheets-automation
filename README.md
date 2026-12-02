Demo project.

Sending personalised emails and invoice reminders from a spreadsheet takes time when each message is written by hand. If several people share the sheet, they may have no way to see which messages went out.

## What it does

- Builds plain-text emails from a template and one row per recipient.
- Attaches Drive files from IDs listed in each row.
- Records each send or error in the sheet and adds a summary to the log.
- Emails a report on demand or once a day, with status counts, the total pending amount, and up to ten errors.

![sheet](docs/sheet.png)
![email](docs/email.png)

## Setup without tools

1. Open a blank Google Sheet and choose **Extensions → Apps Script**.
2. Paste `src/Code.js` into the existing script file. Create a second script file named `lib` and paste in `src/lib.js`.
3. In **Project Settings**, enable **Show "appsscript.json" manifest file in editor**. Replace the manifest with `src/appsscript.json` and save.
4. Reload the sheet and choose **Mailer → Create demo sheets**. Grant the requested access when prompted. This action overwrites **Recipients**, **Template**, and **Log** if they already exist.
5. Choose **Mailer → Send pending emails**. All demo emails go to the account running the setup (the other rows use `+alias` addresses of the same inbox). One row has an intentionally invalid address to show error handling, one is marked `SKIP`.

Edit the subject and body on **Template**. Use placeholders such as `{{name}}`, `{{company}}`, `{{amount}}`, and `{{due_date}}`. In **Recipients**, leave `status` empty to queue a row, or set it to `SKIP` to leave it out. For attachments, put comma-separated Drive file IDs in `attachment_ids`. The account sending the mail needs access to those files. Use plain displayed amounts such as `1200.50` so the report can total them.

Choose **Mailer → Send report now** for an immediate report or **Mailer → Install daily report (9:00)** to schedule a report during the 9 a.m. hour in the script time zone (Asia/Bangkok). Optionally set `REPORT_TO` under **Project Settings → Script properties**. By default the report goes to the account running the script, which is the account that installed the trigger for scheduled reports.

## Setup with clasp

1. From a blank Google Sheet, open **Extensions → Apps Script**. Copy the Script ID from **Project Settings**.
2. With `clasp` available, enable the Apps Script API in your Apps Script user settings and run `clasp login`.
3. Copy `.clasp.json.example` to `.clasp.json` and replace `YOUR_SCRIPT_ID` with the Script ID. Run `clasp push`.
4. Reload the sheet, then use **Mailer → Create demo sheets** and **Mailer → Send pending emails**.

## Limits

- A run tries up to 50 valid pending rows, within the remaining MailApp quota. Typical daily recipient quotas are about 100 for consumer accounts and 1,500 for Google Workspace. Reports also use that quota. See [Google's current quotas](https://developers.google.com/apps-script/guides/services/quotas).
- Apps Script allows six minutes per execution. The script writes each row as it finishes so a later run can continue with the remaining pending rows.

## Safety

A script lock keeps two send runs from overlapping. Only rows with a blank status are eligible to send, so saved `SENT`, `ERROR`, and `SKIP` rows are ignored on later runs. If execution stops after MailApp accepts a message and before its status is saved, that row may be sent again.

The manifest lists the minimum scopes used by the script.

- `spreadsheets.currentonly` to read and update the bound sheet.
- `script.send_mail` to send messages with MailApp.
- `drive.readonly` to read attachments.
- `script.scriptapp` to manage the daily trigger.
- `userinfo.email` to get the running account's email address.
- `script.container.ui` to show the menu and alert.

## Tests

Run `npm test` with Node 24. The tests use Node's built-in test runner and need no installed dependencies.

## По-русски

Это демонстрационный проект для отправки писем из Google Таблицы.
Скрипт подставляет данные из каждой строки в шаблон и при необходимости прикрепляет файлы с Google Диска.
В таблице сохраняются статус отправки и ошибки.
Отчёт можно отправить вручную или получать каждый день по расписанию.
Для проверки создайте демо-листы через меню **Mailer** в пустой таблице.
