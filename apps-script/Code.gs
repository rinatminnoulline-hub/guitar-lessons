/**
 * Приём заявок с лендинга «Уроки и практика игры на гитаре».
 *
 * Что делает:
 *   1. Принимает POST с JSON от формы (site.js).
 *   2. Пишет заявку в Google Таблицу (лист «Заявки»), новые — сверху.
 *   3. Отправляет письмо владельцу.
 *   4. Отправляет уведомление в Telegram (если заданы токен и chat_id).
 *
 * Как подключить — см. README.md рядом с этим файлом.
 */

// ======================= НАСТРОЙКИ =======================
const CONFIG = {
  // Почта, куда приходят заявки (можно несколько через запятую)
  OWNER_EMAIL: 'rinat.minnoulline@gmail.com',

  // ID Google Таблицы. Если скрипт создан из таблицы (Расширения → Apps Script),
  // можно оставить пустым — возьмётся таблица, к которой привязан скрипт.
  SHEET_ID: '',

  // Название листа для заявок
  SHEET_NAME: 'Заявки',

  // Telegram-бот: токен от @BotFather и chat_id получателя.
  // Оставьте пустыми, если Telegram не нужен.
  TELEGRAM_BOT_TOKEN: '',
  TELEGRAM_CHAT_ID: '',

  // Защита от частых отправок с одним и тем же контактом (секунды)
  RATE_LIMIT_SEC: 60,

  // Лист с новостями и ID таблицы, если скрипт не привязан к ней
  NEWS_SHEET_NAME: 'Новости',
  NEWS_SHEET_ID: '',

  // Заголовки листа
  HEADERS: ['Дата', 'Формат', 'Имя', 'Контакт', 'Удобное время', 'Откуда узнали', 'Комментарий', 'Статус', 'Заметки'],
};

// ======================= ОБРАБОТЧИКИ =======================

/** Проверка, что веб-приложение развёрнуто (открывается в браузере).
 *  При ?action=news отдаёт список новостей из листа «Новости». */
function doGet(e) {
  const action = e && e.parameter && e.parameter.action;
  if (action === 'news') return newsResponse_();
  return json_({ ok: true, service: 'guitar-leads', time: new Date().toISOString() });
}

/** НОВОСТИ: список из листа «Новости» (Дата | Заголовок | Текст | Метка | Ссылка | Показывать). */
function newsResponse_() {
  try {
    const sheet = getNewsSheet_();
    if (!sheet) return json_({ ok: true, rows: [] });

    const values = sheet.getDataRange().getValues();
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const r = values[i];
      // дата может прийти как объект Date (правильный путь) — форматируем сами,
      // чтобы год всегда был полный; строки обрабатываются как раньше
      const date = (r[0] instanceof Date)
        ? Utilities.formatDate(r[0], Session.getScriptTimeZone(), 'dd.MM.yyyy')
        : String(r[0] || '').trim();
      const title = (r[1] || '').trim();
      const text = (r[2] || '').trim();
      const tag = (r[3] || '').trim();
      const link = (r[4] || '').trim();
      const show = (r[5] || '').trim().toLowerCase();
      if (!title) continue;
      if (show && show !== 'да' && show !== '1' && show !== 'yes' && show !== 'true') continue;
      rows.push({ date: fixNewsDate_(date), title: title, text: text, tag: tag, link: link });
    }
    return json_({ ok: true, rows: rows });
  } catch (err) {
    console.error('newsResponse_ error: ' + err.message);
    return json_({ ok: false, error: 'Не удалось загрузить новости' });
  }
}

/** getDisplayValues() возвращает форматированное значение ячейки.
 *  Если в таблице дата в числовом формате, она может прийти как «28.12» без года —
 *  тогда подставляем текущий год. */
function fixNewsDate_(s) {
  const m = String(s).match(/^(\d{1,2})[.\/-](\d{1,2})$/);
  if (m) return m[1] + '.' + m[2] + '.' + new Date().getFullYear();
  return s;
}

function getNewsSheet_() {
  const ss = CONFIG.NEWS_SHEET_ID
    ? SpreadsheetApp.openById(CONFIG.NEWS_SHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  return ss.getSheetByName(CONFIG.NEWS_SHEET_NAME);
}

/** Приём заявки. */
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) return json_({ ok: false, error: 'Пустой запрос' });

    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return json_({ ok: false, error: 'Некорректный формат данных' });
    }

    // Honeypot: скрытое поле должно быть пустым. Ботам отвечаем «успехом», но ничего не делаем.
    if (data.website) return json_({ ok: true });

    const lead = {
      format: clean_(data.format, 60) || 'Не указан',
      name: clean_(data.name, 100),
      contact: clean_(data.contact, 120),
      time: clean_(data.time, 60) || 'Не важно',
      source: clean_(data.source, 60) || 'Не указано',
      comment: clean_(data.comment, 2000),
    };

    if (!lead.name || !lead.contact) {
      return json_({ ok: false, error: 'Заполните имя и контакт' });
    }

    // Простая защита от дублей/флуда: один и тот же контакт не чаще RATE_LIMIT_SEC.
    const cache = CacheService.getScriptCache();
    const cacheKey = 'lead:' + lead.contact.toLowerCase();
    if (CONFIG.RATE_LIMIT_SEC > 0 && cache.get(cacheKey)) {
      return json_({ ok: false, error: 'Заявка уже отправлена. Пожалуйста, подождите минуту.' });
    }

    const now = new Date();
    const dateStr = Utilities.formatDate(now, Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm');

    const warnings = [];
    try {
      appendToSheet_(lead, dateStr);
    } catch (err) {
      warnings.push('таблица: ' + err.message);
    }
    try {
      sendEmail_(lead, dateStr);
    } catch (err) {
      warnings.push('почта: ' + err.message);
    }
    try {
      sendTelegram_(lead, dateStr);
    } catch (err) {
      warnings.push('telegram: ' + err.message);
    }

    if (CONFIG.RATE_LIMIT_SEC > 0) cache.put(cacheKey, '1', CONFIG.RATE_LIMIT_SEC);

    if (warnings.length) {
      console.error('Заявка сохранена с ошибками: ' + warnings.join('; '));
    }

    return json_({ ok: true, warnings: warnings });
  } catch (err) {
    console.error('doPost error: ' + err.stack);
    return json_({ ok: false, error: 'Внутренняя ошибка сервера' });
  }
}

// ======================= ЗАПИСЬ В ТАБЛИЦУ =======================

function getSheet_() {
  const ss = CONFIG.SHEET_ID ? SpreadsheetApp.openById(CONFIG.SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Не найдена Google Таблица (проверьте SHEET_ID)');

  let sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(CONFIG.SHEET_NAME);

  const headers = CONFIG.HEADERS;
  const firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const isEmpty = firstRow.join('') === '';
  if (isEmpty) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 130);
    sheet.setColumnWidth(3, 140);
    sheet.setColumnWidth(4, 170);
    sheet.setColumnWidth(7, 320);
  }
  return sheet;
}

function appendToSheet_(lead, dateStr) {
  const sheet = getSheet_();
  const row = [
    dateStr,
    lead.format,
    lead.name,
    lead.contact,
    lead.time,
    lead.source,
    lead.comment,
    'Новая',
    '',
  ];
  // Новые заявки — сверху, сразу под заголовком
  sheet.insertRowAfter(1);
  sheet.getRange(2, 1, 1, row.length).setValues([row]);
}

// ======================= ПИСЬМО =======================

function sendEmail_(lead, dateStr) {
  if (!CONFIG.OWNER_EMAIL || CONFIG.OWNER_EMAIL.indexOf('example.com') !== -1) {
    throw new Error('не указан OWNER_EMAIL');
  }
  const subject = `Новая заявка: ${lead.format} — ${lead.name}`;
  const rows = [
    ['Дата', dateStr],
    ['Формат', lead.format],
    ['Имя', lead.name],
    ['Контакт', lead.contact],
    ['Удобное время', lead.time],
    ['Откуда узнали', lead.source],
    ['Комментарий', lead.comment || '—'],
  ];
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">' +
    '<h2 style="margin:0 0 12px">Новая заявка с сайта</h2>' +
    '<table cellpadding="6" cellspacing="0" style="border-collapse:collapse">' +
    rows.map((r) =>
      '<tr><td style="background:#f4f1ec;font-weight:bold;border:1px solid #ddd">' + esc_(r[0]) +
      '</td><td style="border:1px solid #ddd">' + esc_(r[1]).replace(/\n/g, '<br>') + '</td></tr>'
    ).join('') +
    '</table></div>';

  MailApp.sendEmail({
    to: CONFIG.OWNER_EMAIL,
    subject: subject,
    htmlBody: html,
    body: rows.map((r) => r[0] + ': ' + r[1]).join('\n'),
  });
}

// ======================= TELEGRAM =======================

function sendTelegram_(lead, dateStr) {
  if (!CONFIG.TELEGRAM_BOT_TOKEN || !CONFIG.TELEGRAM_CHAT_ID) return; // не настроен — пропускаем

  const lines = [
    '<b>🎸 Новая заявка с сайта</b>',
    '<b>Формат:</b> ' + esc_(lead.format),
    '<b>Имя:</b> ' + esc_(lead.name),
    '<b>Контакт:</b> ' + esc_(lead.contact),
    '<b>Время:</b> ' + esc_(lead.time),
    '<b>Источник:</b> ' + esc_(lead.source),
  ];
  if (lead.comment) lines.push('<b>Комментарий:</b> ' + esc_(lead.comment));
  lines.push('<i>' + esc_(dateStr) + '</i>');

  const url = 'https://api.telegram.org/bot' + CONFIG.TELEGRAM_BOT_TOKEN + '/sendMessage';
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: CONFIG.TELEGRAM_CHAT_ID,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('Telegram ответил ' + res.getResponseCode() + ': ' + res.getContentText());
  }
}

// ======================= ВСПОМОГАТЕЛЬНОЕ =======================

function clean_(v, maxLen) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function esc_(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ======================= ПРОВЕРКА В РЕДАКТОРЕ =======================

/** Запустите вручную в редакторе Apps Script: проверит таблицу, почту и Telegram. */
function testLead() {
  const fake = {
    format: 'Пробное',
    name: 'Тест',
    contact: '@test',
    time: 'Вечер',
    source: 'Проверка',
    comment: 'Проверочная заявка из редактора Apps Script',
  };
  const dateStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm');
  appendToSheet_(fake, dateStr);
  sendEmail_(fake, dateStr);
  sendTelegram_(fake, dateStr);
  Logger.log('Готово: заявка записана, письмо и Telegram отправлены (если настроены).');
}

/** Запустите один раз, чтобы создать лист с заголовками. */
function setupSheet() {
  getSheet_();
  Logger.log('Лист «' + CONFIG.SHEET_NAME + '» готов.');
}
