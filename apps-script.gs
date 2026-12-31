/**
 * Krëato quotes logger: Google Apps Script web app.
 * Paste into Extensions → Apps Script of the Google Sheet that should hold quotes,
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * Each POST from the calculator appends one row to the "Quotes" tab.
 */

var SHEET_NAME = 'Quotes';
var HEADERS = [
  'Timestamp', 'Company', 'Category', 'Handled by',
  'Posts', 'Bulk posts', 'Carousels', 'Reels', 'Photo pieces', 'Prep',
  'Term (months)', 'Upfront', 'Floor', 'Suggested', 'Quoted', 'Commission', 'Status'
];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var sheet = getSheet_();
    var ts = d.timestamp ? new Date(d.timestamp) : new Date();
    if (isNaN(ts.getTime())) ts = new Date();

    sheet.appendRow([
      ts,
      text_(d.company), text_(d.category), text_(d.handledBy),
      num_(d.posts), num_(d.bulkPosts), num_(d.carousels), num_(d.reels), num_(d.photoPieces), num_(d.prep),
      num_(d.term), text_(d.upfront), num_(d.floor), num_(d.suggested), num_(d.quoted), num_(d.commission),
      text_(d.status || 'sent')
    ]);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Open the web-app URL in a browser to check it is live.
function doGet() {
  return ContentService.createTextOutput('Krëato quotes endpoint is live.');
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('dd mmm yyyy, hh:mm');
    sheet.getRange('M:P').setNumberFormat('₹#,##,##0');
  }
  return sheet;
}

// Stop typed text being read as a spreadsheet formula.
function text_(v) {
  var s = String(v == null ? '' : v).slice(0, 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function num_(v) {
  var n = Number(v);
  return isFinite(n) ? n : '';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
