/**
 * دليل خدمات المحافظات — خادم البيانات (Google Apps Script)
 * ------------------------------------------------------------------
 * يقرأ صفوف الشيت ويرجّعها JSON، وينشئ الشيت تلقائيًا أول مرة عبر ?init=1
 *
 * طريقة النشر: انظر README.md (أربع خطوات).
 */

var SHEET_NAME = 'البيانات';
var HEADERS = [
  'المحافظة',
  'المدينة',
  'الاسم',
  'التصنيف',
  'العنوان',
  'الهاتف',
  'المواعيد',
  'الوصف',
  'خط العرض',
  'خط الطول',
  'مفعّل'
];

var SAMPLE_ROWS = [
  ['الشرقية', 'الزقازيق', 'مستشفى الزقازيق العام', 'صحة', 'شارع مصطفى علي، الحكماء', '0552319485', 'طوارئ 24 ساعة', 'المستشفى العام بالمحافظة', 30.592958, 31.509460, 'نعم'],
  ['الشرقية', 'كفر صقر', 'مستشفى كفر صقر المركزي', 'صحة', '71 شارع التحرير', '0553186088', '', 'المستشفى المركزي الحكومي للمركز', 30.798260, 31.628360, 'نعم'],
  ['الشرقية', 'الزقازيق', 'جامعة الزقازيق', 'تعليم', 'شارع الجامعة', '0552364614', '', 'المقر الرئيسي للجامعة', 30.583920, 31.486540, 'نعم'],
  ['الشرقية', 'الزقازيق', 'ديوان عام محافظة الشرقية', 'مصالح حكومية', 'مقر ديوان عام المحافظة', '0552333391', 'الأحد–الخميس 8:00–15:00', 'مقر المحافظة', 30.597600, 31.505220, 'نعم']
];

/** نقطة الدخول لطلبات GET */
function doGet(e) {
  var params = (e && e.parameter) || {};
  var action = params.action || '';

  if (params.init === '1' || action === 'init') {
    return json(initSpreadsheet());
  }

  if (action === 'ping') {
    return json({ ok: true, service: 'governorate-directory', time: new Date().toISOString() });
  }

  return json(readPlaces());
}

/** نقطة الدخول لطلبات POST — JSON داخل و JSON خارج */
function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    if (body.action === 'init') return json(initSpreadsheet());
    if (body.action === 'list') return json(readPlaces());
    return json({ ok: false, error: 'unknown action' });
  } catch (error) {
    return json({ ok: false, error: String(error) });
  }
}

/** ينشئ الشيت بالأعمدة العربية ويعيد رابطه */
function initSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var existingId = props.getProperty('SPREADSHEET_ID');

  if (existingId) {
    try {
      var found = SpreadsheetApp.openById(existingId);
      return {
        ok: true,
        created: false,
        spreadsheetId: existingId,
        spreadsheetUrl: found.getUrl(),
        message: 'الشيت موجود بالفعل — افتح الرابط وأضف صفوفك.'
      };
    } catch (error) {
      // الملف اتحذف أو الإذن اتلغى: ننشئ واحدًا جديدًا
    }
  }

  var ss = SpreadsheetApp.create('دليل خدمات المحافظات — البيانات');
  var sheet = ss.getSheets()[0];
  sheet.setName(SHEET_NAME);
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#0e1a20').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.getRange(2, 1, SAMPLE_ROWS.length, HEADERS.length).setValues(SAMPLE_ROWS);
  sheet.setColumnWidth(1, 120);
  sheet.setColumnWidth(2, 120);
  sheet.setColumnWidth(3, 220);
  sheet.setColumnWidth(5, 240);
  sheet.setColumnWidth(8, 260);

  props.setProperty('SPREADSHEET_ID', ss.getId());

  return {
    ok: true,
    created: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    message: 'تم إنشاء الشيت. أضف صفوفك ثم أعد تحميل الموقع.'
  };
}

/** يقرأ كل الصفوف المفعّلة ويرجّعها JSON */
function readPlaces() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) {
    return { ok: false, error: 'لم يتم إنشاء الشيت بعد. افتح رابط النشر مع ?init=1 مرة واحدة.', needInit: true };
  }

  var ss = SpreadsheetApp.openById(id);
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    return { ok: true, count: 0, places: [], updated: new Date().toISOString() };
  }

  var head = values[0].map(function (h) { return String(h).trim(); });
  var index = {};
  head.forEach(function (h, i) { index[h] = i; });

  function cell(row, name) {
    var i = index[name];
    if (i === undefined) return '';
    var v = row[i];
    return v === null || v === undefined ? '' : String(v).trim();
  }

  var places = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var name = cell(row, 'الاسم');
    if (!name) continue;
    var active = cell(row, 'مفعّل');
    if (active && /^(لا|no|false|0|معطل)$/i.test(active)) continue;

    var lat = parseFloat(cell(row, 'خط العرض'));
    var lng = parseFloat(cell(row, 'خط الطول'));
    if (isNaN(lat) || isNaN(lng)) continue;

    places.push({
      gov: cell(row, 'المحافظة'),
      unit: cell(row, 'المدينة'),
      name: name,
      cat: cell(row, 'التصنيف'),
      address: cell(row, 'العنوان'),
      phone: cell(row, 'الهاتف'),
      hours: cell(row, 'المواعيد'),
      desc: cell(row, 'الوصف'),
      lat: lat,
      lng: lng
    });
  }

  return { ok: true, count: places.length, places: places, updated: new Date().toISOString() };
}

/** رد JSON مع سماحيات CORS */
function json(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
