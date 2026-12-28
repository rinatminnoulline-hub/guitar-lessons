// Лендинг «Уроки и практика игры на гитаре». Каталог песен, форма заявки, мобильное меню.
// Заявки уходят в Google Apps Script (см. папку apps-script и README.md там же).

const ENDPOINT = 'https://script.google.com/macros/s/AKfycbyOqfhpV8z7sTYyKGRRQjQTHigGddOGmq75Xy7oYeOH8lSEQhKQKQZrmLXNRkGqBoGB/exec'; // веб-приложение Google Apps Script

const PAGE = 12;
let songs = [];
let shown = PAGE;

const $ = (s) => document.querySelector(s);

// ---------- каталог ----------
async function loadSongs() {
  const count = $('#count');
  try {
    const res = await fetch('data/songs.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    songs = await res.json();
    initFilters();
    render();
  } catch (e) {
    console.error('catalog error:', e);
    count.textContent = 'Не удалось загрузить каталог. Откройте полный каталог по ссылке выше.';
  }
}

function uniq(arr) { return [...new Set(arr)].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ru')); }

function initFilters() {
  const fill = (id, field) => {
    const sel = $(id);
    uniq(songs.map((s) => s[field]))
      .forEach((v) => { const o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); });
  };
  fill('#fLang', 'lang'); fill('#fGenre', 'genre'); fill('#fKey', 'key');
  // каподастр: показываем только ненулевые
  const capoSel = $('#fCapo');
  uniq(songs.map((s) => s.capo).filter((c) => c && c !== '0')).forEach((v) => {
    const o = document.createElement('option'); o.value = v; o.textContent = 'Капо ' + v; capoSel.appendChild(o);
  });
}

function filtered() {
  const q = $('#q').value.trim().toLowerCase();
  const lang = $('#fLang').value, genre = $('#fGenre').value, key = $('#fKey').value, capo = $('#fCapo').value;
  return songs.filter((s) =>
    (!q || s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q)) &&
    (!lang || s.lang === lang) &&
    (!genre || s.genre === genre) &&
    (!key || s.key === key) &&
    (!capo || s.capo === capo)
  );
}

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function render() {
  const list = filtered();
  $('#count').textContent = `Найдено песен: ${list.length} · всего в каталоге: ${songs.length}`;
  const box = $('#songs');
  if (!list.length) { box.innerHTML = '<div class="empty">Ничего не нашлось. Попробуйте другой запрос или сбросьте фильтры.</div>'; $('#more').hidden = true; return; }
  const part = list.slice(0, shown);
  box.innerHTML = part.map((s) => `
    <article class="song">
      <div class="song-top"><span>${esc(s.genre)}</span><span>${esc(s.lang)}</span></div>
      <h3>${esc(s.title)}</h3>
      <div class="artist">${esc(s.artist)}</div>
      <div class="song-foot">
        <span>Тональность <strong>${esc(s.key) || '—'}</strong> · Капо <strong>${s.capo && s.capo !== '0' ? esc(s.capo) : '—'}</strong></span>
        <span class="btns">
          ${s.link ? `<a class="acc" href="${esc(s.link)}" target="_blank" rel="noopener">аккорды</a>` : ''}
          <a href="#lead" data-format="Разбор песни" data-song="${esc(s.title)}">разобрать →</a>
        </span>
      </div>
    </article>`).join('');
  const more = $('#more');
  more.hidden = list.length <= shown;
  more.textContent = `Показать ещё (${Math.min(PAGE, list.length - shown)})`;
}

['#q', '#fLang', '#fGenre', '#fKey', '#fCapo'].forEach((id) => {
  const el = $(id);
  el.addEventListener('input', () => { shown = PAGE; render(); });
  el.addEventListener('change', () => { shown = PAGE; render(); });
});

$('#more').addEventListener('click', () => { shown += PAGE; render(); });

// ---------- форма заявки ----------
const chips = $('#chips');
let format = 'Пробное';

function setFormat(f) {
  format = f;
  [...chips.children].forEach((c) => c.classList.toggle('on', c.textContent === f));
}

chips.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (b) setFormat(b.textContent);
});

// кнопки «разобрать песню» / «записаться на джем» подставляют формат и комментарий
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-format]');
  if (!a) return;
  // закрытое мобильное меню — закрыть
  $('#nav').classList.remove('open');
  $('#burger').classList.remove('on');
  $('#burger').setAttribute('aria-expanded', 'false');
  // если формы уже нет (после отправки заявки) — не падаем
  const c = $('#fComment');
  if (!c) return;
  // ссылка ведёт на #lead — прокручиваем сами, чтобы не было прыжка
  if (a.tagName === 'A') e.preventDefault();
  setFormat(a.dataset.format);
  if (a.dataset.song) {
    c.value = `Хочу разобрать: «${a.dataset.song}»`;
  }
  // плавно к форме и фокус на поле «Имя» (после прокрутки, чтобы клавиатура не сбивала скролл)
  $('#formCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => {
    const nameInput = $('#fName');
    if (nameInput) nameInput.focus({ preventScroll: true });
  }, 450);
});

// ---------- телефон: на ПК клик по номеру копирует его в буфер ----------
const isDesktop = typeof window !== 'undefined' && window.matchMedia
  && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const PHONE_DISPLAY = '+7 985 997-89-90';

function toast(text) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('on'), 2400);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* переходим к запасному способу */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}

if (isDesktop) {
  // подсказка в карточке контакта
  document.querySelectorAll('a.contact[href^="tel:"] small').forEach((s) => {
    s.textContent = 'клик — скопировать номер';
  });
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('a[href^="tel:"]');
    if (!a) return;
    e.preventDefault();
    const ok = await copyText(a.getAttribute('href').replace(/^tel:/, ''));
    toast(ok ? `Номер скопирован: ${PHONE_DISPLAY}` : `Позвоните: ${PHONE_DISPLAY}`);
  });
}

async function submitForm(e) {
  e.preventDefault();
  const name = $('#fName').value.trim();
  const contact = $('#fContact').value.trim();
  const err = $('#fError');
  const btn = $('#leadForm .submit');

  const showError = (text) => {
    err.textContent = text;
    err.hidden = false;
  };

  if (!name || !contact) {
    showError('Заполните имя и контакт — иначе я не смогу ответить.');
    return;
  }
  err.hidden = true;

  if (!ENDPOINT) {
    showError('Форма ещё не подключена. Напишите в Telegram @Rinat_Minnullin или позвоните: +7 985 997-89-90.');
    return;
  }

  const payload = {
    format,
    name,
    contact,
    time: $('#fTime').value,
    source: $('#fSource').value,
    comment: $('#fComment').value.trim(),
    website: $('#fWebsite') ? $('#fWebsite').value : '', // honeypot
  };

  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Отправляю…';

  try {
    // Без заголовков Content-Type: запрос уходит как text/plain — без CORS-preflight,
    // который Google Apps Script не обрабатывает.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error('HTTP ' + res.status);
    const result = await res.json();
    if (!result || !result.ok) throw new Error((result && result.error) || 'Ошибка сервера');

    lastName = name;
    lastContact = contact;
    showSuccess(payload);
  } catch (ex) {
    console.error('lead error:', ex);
    btn.disabled = false;
    btn.textContent = original;
    // серверные сообщения понятны пользователю (например, «Заявка уже отправлена.
    // Пожалуйста, подождите минуту.») — показываем их как есть
    const msg = ex && ex.message;
    const serverMsg = msg && msg !== 'Ошибка сервера' && !/^HTTP \d/.test(msg);
    showError(serverMsg
      ? `${msg} Попробуйте ещё раз чуть позже или напишите в Telegram @Rinat_Minnullin.`
      : 'Не удалось отправить заявку. Напишите в Telegram @Rinat_Minnullin или позвоните: +7 985 997-89-90.');
  }
}

// HTML формы — чтобы можно было вернуть форму после экрана успеха без перезагрузки
const LEAD_FORM_HTML = $('#formCard').innerHTML;

let lastName = '';
let lastContact = '';

function showSuccess(p) {
  $('#formCard').innerHTML = `
    <div class="ok">
      <div class="ok-ico">✓</div>
      <h3>Заявка принята, ${esc(p.name)}!</h3>
      <p>Формат: <strong>${esc(p.format)}</strong>. Я свяжусь с вами по контакту <strong>${esc(p.contact)}</strong> в ближайшее время.<br>А пока можно написать или позвонить напрямую:</p>
      <div class="actions">
        <a class="btn" href="https://t.me/Rinat_Minnullin" target="_blank" rel="noopener">Написать в Telegram</a>
        <a class="btn btn-ghost" href="tel:+79859978990">Позвонить</a>
      </div>
      <button type="button" class="btn btn-ghost ok-again" id="leadAgain">Отправить ещё одну заявку</button>
    </div>`;
  $('#leadAgain').addEventListener('click', restoreForm);
}

// возвращает форму на место (форма удалена из DOM при успехе — берём сохранённый HTML)
function restoreForm() {
  const card = $('#formCard');
  card.innerHTML = LEAD_FORM_HTML;
  $('#leadForm').addEventListener('submit', submitForm);
  // чипсы формата: состояние хранится в переменной format, восстанавливаем подсветку
  [...card.querySelectorAll('#chips .chip')].forEach((c) => c.classList.toggle('on', c.textContent === format));
  // поля заполняем данными прошлой заявки — удобно для повторной отправки
  $('#fName').value = lastName;
  $('#fContact').value = lastContact;
  $('#fName').focus();
}

$('#leadForm').addEventListener('submit', submitForm);

// ---------- мобильное меню ----------
$('#burger').addEventListener('click', () => {
  const open = $('#nav').classList.toggle('open');
  $('#burger').classList.toggle('on', open);
  $('#burger').setAttribute('aria-expanded', String(open));
});
document.querySelectorAll('#nav a').forEach((a) => a.addEventListener('click', () => {
  $('#nav').classList.remove('open');
  $('#burger').classList.remove('on');
}));

// ---------- новости / анонсы ----------
// Новости приходят из Google Таблицы (лист «Новости») через Apps Script:
// GET <ENDPOINT>?action=news → { ok: true, rows: [{ date, title, text, tag, link }] }
// Колонки в таблице: Дата | Заголовок | Текст | Метка | Ссылка | Показывать
const NEWS_URL = ENDPOINT ? ENDPOINT + '?action=news' : '';
const NEWS_PAGE = 3;
let news = [];
let newsShown = NEWS_PAGE;

function parseNewsDate(v) {
  // дата может прийти как «дд.мм.гггг», «дд.мм», «гггг-мм-дд» или объект Date
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]).getTime();
  const m2 = s.match(/^(\d{1,2})[.\/-](\d{1,2})$/);
  if (m2) return new Date(new Date().getFullYear(), +m2[2] - 1, +m2[1]).getTime();
  const d = new Date(s);
  return isNaN(d) ? 0 : d.getTime();
}

function fmtNewsDate(v) {
  const d = new Date(parseNewsDate(v));
  if (isNaN(d)) return '';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

async function loadNews() {
  const box = $('#newsList');
  if (!NEWS_URL) {
    box.innerHTML = '<div class="empty">Раздел «Новости» пока пуст. Скоро здесь появятся анонсы.</div>';
    return;
  }
  try {
    const res = await fetch(NEWS_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    news = (json.rows || [])
      .filter((n) => n && n.title)
      .sort((a, b) => parseNewsDate(b.date) - parseNewsDate(a.date));
    renderNews();
  } catch (e) {
    console.error('news error:', e);
    box.innerHTML = '<div class="empty">Не удалось загрузить новости. Попробуйте позже.</div>';
  }
}

function renderNews() {
  const box = $('#newsList');
  const more = $('#newsMore');
  if (!news.length) {
    box.innerHTML = '<div class="empty">Раздел «Новости» пока пуст. Скоро здесь появятся анонсы.</div>';
    more.hidden = true;
    return;
  }
  const part = news.slice(0, newsShown);
  box.innerHTML = part.map((n) => `
    <article class="news-item">
      <div class="news-top">
        <span class="news-tag">${esc(n.tag) || 'Новость'}</span>
        <span class="news-date">${esc(fmtNewsDate(n.date))}</span>
      </div>
      <h3>${esc(n.title)}</h3>
      ${n.text ? `<p>${esc(n.text)}</p>` : ''}
      ${n.link ? `<a class="news-link" href="${esc(n.link)}" target="_blank" rel="noopener">Подробнее ↗</a>` : ''}
    </article>`).join('');
  more.hidden = news.length <= newsShown;
  more.textContent = `Показать ещё (${Math.min(NEWS_PAGE, news.length - newsShown)})`;
}

$('#newsMore').addEventListener('click', () => { newsShown += NEWS_PAGE; renderNews(); });

loadSongs();
loadNews();