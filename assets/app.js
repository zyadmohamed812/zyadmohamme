/* ==========================================================================
   app.js — دليل مصر: خدمات المحافظات على الخريطة
   المسار: المحافظة ← المدينة/المركز ← الخدمات على الخريطة
   ========================================================================== */

import * as D from './data.js';
import {
    createMap, fitBounds, fitToPoints, addGovTargets, addPins,
    highlightPin, clearGroup, shapeBounds, pinSvg, L,
} from './map.js';
import { CONFIG } from '../config.js';

const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    chevron: '<path d="M15 6l-6 6 6 6"/>',
    phone: '<path d="M6.5 3h3l1.5 4-2 1.5a12 12 0 0 0 5.5 5.5L16 12l4 1.5v3A2.5 2.5 0 0 1 17.5 20A14.5 14.5 0 0 1 4 6.5 2.5 2.5 0 0 1 6.5 3z"/>',
    pin: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    external: '<path d="M14 4h6v6M20 4l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    route: '<path d="M4 19h4a4 4 0 0 0 4-4V9a4 4 0 0 1 4-4h4"/><path d="M17 2l3 3-3 3M7 22l-3-3 3-3"/>',
    building: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5"/>',
    map: '<path d="M9 4L3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4z"/><path d="M9 4v13M15 6.5v13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
};

function ic(name, size) {
    const s = size || 16;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" '
        + 'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>';
}

const TYPE_LABEL = { markaz: 'مركز', city: 'مدينة', district: 'حي' };

let rootEl = null;
let currentMap = null;
let homeQuery = '';
let unitQuery = '';
let unitCat = 'all';
let openPlaceId = null;
let sheetOpen = false;

/* ---------------------------------------------------------------- router */
function parseRoute() {
    const hash = (window.location.hash || '').replace(/^#\/?/, '');
    const parts = hash.split('/').filter(Boolean);
    if (parts[0] === 'g' && parts[1]) {
        if (parts[2] === 'u' && parts[3]) return { name: 'unit', gov: parts[1], unit: parts[3] };
        return { name: 'gov', gov: parts[1] };
    }
    return { name: 'home' };
}

function go(path) {
    window.location.hash = path;
    window.scrollTo(0, 0);
}

function destroyMap() {
    if (currentMap && currentMap.map) {
        try { currentMap.map.remove(); } catch (error) { /* ignore */ }
    }
    currentMap = null;
}

/* ---------------------------------------------------------------- shell */
function shell(body, pill) {
    return ''
        + '<div class="gd-app">'
        + '  <header class="gd-top">'
        + '    <a class="gd-logo" href="#/" aria-label="الرئيسية">' + ic('map', 19) + '</a>'
        + '    <div class="gd-brand"><b>دليل مصر</b><span>خدمات المحافظات على الخريطة</span></div>'
        + '    <div class="gd-spacer"></div>'
        + '    <div class="gd-pill' + (pill === 'sheet' ? ' is-live' : '') + '"><i></i>'
        + (pill === 'sheet' ? 'متصل بجوجل شيت' : 'بيانات تجريبية') + '</div>'
        + '  </header>'
        + '  <main class="gd-main">' + body + '</main>'
        + '  <footer class="gd-foot">'
        + '    الخريطة: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">مساهمو OpenStreetMap</a>'
        + '    · الأماكن موثّقة من أدلة عامة وتُحدَّث من جوجل شيت'
        + '  </footer>'
        + '</div>';
}

function crumbs(items, dark) {
    return '<nav class="gd-crumbs">' + items.map(function (item, index) {
        const sep = index ? '<em>/</em>' : '';
        return sep + (item.href
            ? '<a href="' + item.href + '">' + item.label + '</a>'
            : '<span style="opacity:.9">' + item.label + '</span>');
    }).join('') + '</nav>';
}

/* ---------------------------------------------------------------- home */
function renderHome() {
    const sharqiaUnits = D.unitsOf('EG-SHR');
    const sharqiaPlaces = D.placesOfGov('EG-SHR');

    const body = ''
        + '<section class="gd-hero">'
        + '  <div class="gd-hero-img"></div>'
        + '  <div class="gd-hero-in">'
        + '    <div class="gd-kicker">خريطة إرشادية</div>'
        + '    <h1>دليل خدمات محافظات مصر</h1>'
        + '    <p>اختار المحافظة، بعدها المدينة أو المركز، وشوف الخدمات على الخريطة: مطاعم، مصالح حكومية، صحة، تعليم، ترفيه وخدمات.</p>'
        + '    <div class="gd-stats">'
        + '      <div class="gd-stat"><b>' + D.governorates.length + '</b><span>محافظة</span></div>'
        + '      <div class="gd-stat"><b>' + sharqiaUnits.length + '</b><span>مدينة ومركز بالشرقية</span></div>'
        + '      <div class="gd-stat"><b>' + sharqiaPlaces.length + '</b><span>خدمة موثّقة</span></div>'
        + '    </div>'
        + '  </div>'
        + '</section>'
        + '<div class="gd-wrap">'
        + '  <section class="gd-sec">'
        + '    <div class="gd-sec-head"><h2>خريطة المحافظات</h2><span>اضغط على المحافظة</span></div>'
        + '    <div class="gd-map" id="gd-map"></div>'
        + '  </section>'
        + '  <section class="gd-sec">'
        + '    <div class="gd-sec-head"><h2>المحافظات</h2><span>' + D.governorates.length + ' محافظة</span></div>'
        + '    <label class="gd-search" style="background:var(--paper);box-shadow:var(--sh-1)">' + ic('search', 16)
        + '      <input id="gd-gov-search" type="search" placeholder="دوّر على محافظة…" value="' + escapeAttr(homeQuery) + '" />'
        + '    </label>'
        + '    <div class="gd-grid" id="gd-gov-list" style="margin-top:11px">' + govCards() + '</div>'
        + '  </section>'
        + '</div>';

    rootEl.innerHTML = shell(body, D.store.source);

    const mapEl = rootEl.querySelector('#gd-map');
    currentMap = createMap(mapEl, { boundaries: D.boundaries, compact: true, mode: 'vector' });
    const targets = D.governorates.map(function (g) {
        return { id: g.id, name: g.name, shape: D.boundaries.govs[g.id], hasData: g.id === 'EG-SHR' };
    }).filter(function (g) { return g.shape; });
    addGovTargets(currentMap, targets, function (id) { go('/g/' + id); });
    const all = targets.reduce(function (acc, t) { return acc.concat(t.shape); }, []);
    fitBounds(currentMap, shapeBounds(all), [16, 16]);

    rootEl.querySelector('#gd-gov-search').addEventListener('input', function (event) {
        homeQuery = event.target.value;
        rootEl.querySelector('#gd-gov-list').innerHTML = govCards();
        bindGovCards();
    });
    bindGovCards();
    window.requestAnimationFrame(function () { if (currentMap) currentMap.map.invalidateSize(); });
}

function govCards() {
    const q = D.normalizeName(homeQuery);
    return D.governorates.filter(function (g) {
        return !q || D.normalizeName(g.name).indexOf(q) > -1 || D.normalizeName(g.nameEn).indexOf(q) > -1;
    }).map(function (g) {
        const unitCount = D.unitsOf(g.id).length;
        const placeCount = D.placesOfGov(g.id).length;
        const live = unitCount > 0;
        const sub = live
            ? unitCount + ' وحدة إدارية · ' + placeCount + ' خدمة'
            : 'لم تُضف مدنها بعد';
        return ''
            + '<button class="gd-gov-card' + (live ? ' is-live' : '') + '" data-gov="' + g.id + '" type="button">'
            + (live ? '<span class="gd-gov-mark">' + ic('pin', 17) + '</span>' : '')
            + '  <span class="gd-gov-body"><b>' + g.name + '</b><small>' + sub + '</small></span>'
            + '  <span class="gd-chev">' + ic('chevron', 18) + '</span>'
            + '</button>';
    }).join('') || '<div class="gd-empty"><h3>لا توجد نتيجة</h3><p>جرّب اسمًا آخر.</p></div>';
}

function bindGovCards() {
    rootEl.querySelectorAll('[data-gov]').forEach(function (el) {
        el.addEventListener('click', function () { go('/g/' + el.getAttribute('data-gov')); });
    });
}

/* ---------------------------------------------------------------- governorate */
function renderGov(govId) {
    const gov = D.govById(govId);
    if (!gov) { go('/'); return; }
    const govUnits = D.unitsOf(gov.id);
    const govPlaces = D.placesOfGov(gov.id);

    const body = ''
        + '<section class="gd-band"><div class="gd-wrap">'
        + crumbs([{ label: 'الرئيسية', href: '#/' }, { label: gov.name }])
        + '<h1>محافظة ' + gov.name + '</h1>'
        + '<p>' + (govUnits.length
            ? govUnits.length + ' وحدة إدارية · ' + govPlaces.length + ' خدمة موثّقة'
            : 'المدن والخدمات لم تُضف بعد لهذه المحافظة') + '</p>'
        + '</div></section>'
        + '<div class="gd-wrap">'
        + '  <div class="gd-map" id="gd-map"></div>'
        + (govUnits.length
            ? '<section class="gd-sec"><div class="gd-sec-head"><h2>المدن والمراكز</h2><span>'
              + govUnits.length + ' وحدة مسجّلة</span></div>'
              + '<div class="gd-grid is-units">' + unitCards(gov.id) + '</div>'
              + '<p class="gd-note">القائمة مسجّلة يدويًا وقابلة للزيادة: أي مدينة أو مركز جديد يتضاف من الشيت ومن ملف الوحدات.</p>'
              + '</section>'
            : '<section class="gd-sec">' + emptyGov(gov) + '</section>')
        + '</div>';

    rootEl.innerHTML = shell(body, D.store.source);

    const mapEl = rootEl.querySelector('#gd-map');
    currentMap = createMap(mapEl, { boundaries: D.boundaries, activeGov: gov.id, mode: 'vector' });
    fitBounds(currentMap, shapeBounds(D.boundaries.govs[gov.id]), [26, 26]);

    if (govUnits.length) {
        addUnitDots(currentMap, govUnits);
        rootEl.querySelectorAll('[data-unit]').forEach(function (el) {
            el.addEventListener('click', function () {
                go('/g/' + gov.id + '/u/' + el.getAttribute('data-unit'));
            });
            el.addEventListener('mouseenter', function () { highlightUnit(el.getAttribute('data-unit')); });
        });
    }
    window.requestAnimationFrame(function () { if (currentMap) currentMap.map.invalidateSize(); });
}

function addUnitDots(mapState, govUnits) {
    const group = L.layerGroup().addTo(mapState.map);
    mapState.unitGroup = group;
    mapState.unitDots = {};
    govUnits.forEach(function (u) {
        if (!u.center) return;
        const count = D.placesOfUnit(u.id).length;
        const marker = L.marker(u.center, {
            icon: L.divIcon({
                className: 'gd-unit-wrap',
                html: '<div class="gd-unit-dot' + (count ? '' : ' is-empty') + '"></div>',
                iconSize: [15, 15],
                iconAnchor: [7.5, 7.5],
            }),
            title: u.name,
        }).addTo(group);
        marker.bindTooltip(u.name + (count ? ' · ' + count + ' خدمة' : ''), { className: 'gd-tip', direction: 'top', offset: [0, -8] });
        marker.on('click', function () { go('/g/' + u.gov + '/u/' + u.id); });
        mapState.unitDots[u.id] = marker;
    });
}

function highlightUnit(id) {
    if (!currentMap || !currentMap.unitDots) return;
    Object.keys(currentMap.unitDots).forEach(function (key) {
        const el = currentMap.unitDots[key].getElement();
        if (!el) return;
        const dot = el.querySelector('.gd-unit-dot');
        if (dot) dot.classList.toggle('is-active', key === id);
    });
}

function unitCards(govId) {
    return D.unitsOf(govId).map(function (u) {
        const count = D.placesOfUnit(u.id).length;
        return ''
            + '<button class="gd-unit-card" type="button" data-unit="' + u.id + '">'
            + '  <span class="gd-badge">' + (TYPE_LABEL[u.type] || 'وحدة') + '</span>'
            + '  <b>' + u.name + '</b>'
            + '  <span class="gd-count' + (count ? ' has' : '') + '">'
            + (count ? count + ' خدمة على الخريطة' : 'لا خدمات بعد') + '</span>'
            + '</button>';
    }).join('');
}

function emptyGov(gov) {
    return ''
        + '<div class="gd-empty">'
        + '  <div class="gd-empty-ic">' + ic('building', 22) + '</div>'
        + '  <h3>مدن ' + gov.name + ' جاهزة للبدء</h3>'
        + '  <p>الهيكل مبني بالكامل: أول ما تضيف صفوفًا في جوجل شيت باسم المحافظة والمدينة، تظهر المدن والخدمات هنا على الخريطة من غير أي تعديل في الكود.</p>'
        + '  <button class="gd-btn is-primary" type="button" data-goto="/g/EG-SHR">شوف مثال الشرقية كامل</button>'
        + '</div>';
}

/* ---------------------------------------------------------------- unit (city) */
function renderUnit(govId, unitId) {
    const gov = D.govById(govId);
    const unit = D.unitById(unitId);
    if (!gov || !unit) { go('/'); return; }
    const all = D.placesOfUnit(unit.id);
    const cats = categoriesWithCounts(all);

    const body = ''
        + '<div class="gd-wrap">'
        + '  <div class="gd-lead">'
        + '    <a class="gd-back" href="#/g/' + gov.id + '" aria-label="رجوع">' + ic('chevron', 18) + '</a>'
        + '    <div class="gd-lead-t"><b>' + unit.name + '</b><span>' + gov.name + ' · ' + (TYPE_LABEL[unit.type] || 'وحدة') + '</span></div>'
        + '    <div class="gd-lead-c">' + (all.length ? all.length + ' خدمة' : 'فارغة') + '</div>'
        + '  </div>'
        + '</div>'
        + '<div class="gd-split" id="gd-split">'
        + '  <div class="gd-stage">'
        + '    <div class="gd-map" id="gd-map"></div>'
        + '    <div class="gd-float">'
        + '      <div class="gd-chips" id="gd-chips">' + chips(cats) + '</div>'
        + '      <label class="gd-search">' + ic('search', 16)
        + '        <input id="gd-q" type="search" placeholder="دوّر على اسم الخدمة أو الشارع…" value="' + escapeAttr(unitQuery) + '" />'
        + '      </label>'
        + '    </div>'
        + '  </div>'
        + '  <div class="gd-sheet" id="gd-sheet">'
        + '    <button class="gd-sheet-handle" type="button" id="gd-handle" aria-label="اعرض القائمة"><span></span></button>'
        + '    <div class="gd-sheet-head"><b>' + unit.name + '</b><span id="gd-count">'
        + (all.length ? all.length + ' خدمة على الخريطة' : 'لا خدمات بعد') + '</span></div>'
        + '    <div class="gd-sheet-body" id="gd-places"></div>'
        + '  </div>'
        + '</div>';

    rootEl.innerHTML = shell(body, D.store.source);

    const mapEl = rootEl.querySelector('#gd-map');
    currentMap = createMap(mapEl, {
        boundaries: D.boundaries,
        activeGov: gov.id,
        activeUnit: unit.id,
        unitCenter: unit.center,
        unitLabels: D.unitsOf(gov.id).map(function (u) { return { name: u.name, center: u.center }; }),
    });
    const shape = D.boundaries.units[unit.id];
    if (shape) fitBounds(currentMap, shapeBounds(shape), [26, 26]);
    else if (unit.center) currentMap.map.setView(unit.center, 13, { animate: false });
    else fitBounds(currentMap, shapeBounds(D.boundaries.govs[gov.id]), [26, 26]);

    const shown = renderPlaceList(unit);
    if (shown && shown.length) {
        const narrow = window.matchMedia('(max-width: 1023px)').matches;
        fitToPoints(currentMap, shown.map(function (p) { return [p.lat, p.lng]; }), {
            padX: 44,
            padTop: 92,
            padBottom: narrow ? 240 : 64,
            maxZoom: 15,
        });

    }

    rootEl.querySelector('#gd-q').addEventListener('input', function (event) {
        unitQuery = event.target.value;
        renderPlaceList(unit);
    });
    rootEl.querySelectorAll('[data-cat]').forEach(function (el) {
        el.addEventListener('click', function () {
            unitCat = el.getAttribute('data-cat');
            rootEl.querySelectorAll('[data-cat]').forEach(function (x) { x.classList.toggle('is-on', x === el); });
            renderPlaceList(unit);
        });
    });
    const handle = rootEl.querySelector('#gd-handle');
    if (handle) {
        handle.addEventListener('click', function () {
            sheetOpen = !sheetOpen;
            rootEl.querySelector('#gd-sheet').classList.toggle('is-open', sheetOpen);
        });
    }
    window.requestAnimationFrame(function () { if (currentMap) currentMap.map.invalidateSize(); });
}

function categoriesWithCounts(list) {
    return D.categories.map(function (c) {
        return {
            id: c.id,
            name: c.name,
            color: c.color,
            count: list.filter(function (p) { return p.cat === c.id; }).length,
        };
    });
}

function chips(cats) {
    const total = cats.reduce(function (sum, c) { return sum + c.count; }, 0);
    let html = '<button class="gd-chip' + (unitCat === 'all' ? ' is-on' : '') + '" type="button" data-cat="all">'
        + 'الكل <b>' + total + '</b></button>';
    cats.forEach(function (c) {
        html += '<button class="gd-chip' + (unitCat === c.id ? ' is-on' : '') + '" type="button" data-cat="' + c.id + '">'
            + '<i style="background:' + c.color + '"></i>' + c.name + ' <b>' + c.count + '</b></button>';
    });
    return html;
}

function filtered(list) {
    const q = D.normalizeName(unitQuery);
    return list.filter(function (p) {
        if (unitCat !== 'all' && p.cat !== unitCat) return false;
        if (!q) return true;
        return D.normalizeName(p.name).indexOf(q) > -1 || D.normalizeName(p.address).indexOf(q) > -1;
    });
}

function renderPlaceList(unit) {
    const all = D.placesOfUnit(unit.id);
    const list = filtered(all);
    const box = rootEl.querySelector('#gd-places');
    if (!box) return;

    if (!all.length) {
        box.innerHTML = ''
            + '<div class="gd-empty">'
            + '  <div class="gd-empty-ic">' + ic('plus', 22) + '</div>'
            + '  <h3>لا توجد خدمات هنا بعد</h3>'
            + '  <p>أضِف صفًا في جوجل شيت باسم المدينة «' + unit.name + '» والتصنيف والعنوان وخط العرض والطول، ويظهر على الخريطة فورًا.</p>'
            + '</div>';
        if (currentMap) clearGroup(currentMap, 'pinGroup');
        return;
    }

    if (!list.length) {
        box.innerHTML = '<div class="gd-empty"><h3>لا توجد نتيجة</h3><p>جرّب تصنيفًا آخر أو كلمة بحث مختلفة.</p></div>';
        if (currentMap) clearGroup(currentMap, 'pinGroup');
        return list;
    } else {
        box.innerHTML = list.map(function (p, i) { return placeCard(p, i); }).join('');
    }

    box.querySelectorAll('[data-place]').forEach(function (el) {
        el.addEventListener('click', function (event) {
            if (event.target.closest('a')) return;
            openPlace(el.getAttribute('data-place'));
        });
    });

    if (currentMap) {
        clearGroup(currentMap, 'pinGroup');
        addPins(currentMap, list, D.categories, function (id) {
            openPlace(id, true);
        });
        if (openPlaceId) highlightPin(currentMap, openPlaceId);
    }
    return list;
}

function openPlace(id, fromMap) {
    openPlaceId = id;
    const cards = rootEl.querySelectorAll('[data-place]');
    cards.forEach(function (card) {
        const isTarget = card.getAttribute('data-place') === id;
        card.classList.toggle('is-open', isTarget);
        if (isTarget && fromMap) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    if (!sheetOpen) {
        sheetOpen = true;
        const sheet = rootEl.querySelector('#gd-sheet');
        if (sheet) sheet.classList.add('is-open');
    }
    if (currentMap) {
        highlightPin(currentMap, id);
        const marker = currentMap.pins[id];
        if (marker && fromMap) currentMap.map.panTo(marker.getLatLng(), { animate: true });
    }
}

function placeCard(place, index) {
    const cat = D.categoryById(place.cat);
    const open = place.id === openPlaceId;
    const delay = Math.min(index, 8) * 28;
    return ''
        + '<article class="gd-place' + (open ? ' is-open' : '') + '" data-place="' + place.id + '" style="animation-delay:' + delay + 'ms;--cat:' + cat.color + '">'
        + '  <button class="gd-place-head" type="button">'
        + '    <span class="gd-place-ic" style="background:' + cat.color + '">' + pinSvg(place.cat) + '</span>'
        + '    <span class="gd-place-main"><b>' + escapeHtml(place.name) + '</b><small>' + escapeHtml(place.address || '') + '</small></span>'
        + '    <span class="gd-cat-tag">' + cat.name + '</span>'
        + '    <span class="gd-place-chev">' + ic('chevron', 16) + '</span>'
        + '  </button>'
        + '  <div class="gd-place-body">'
        + (place.desc ? '<p>' + escapeHtml(place.desc) + '</p>' : '')
        + '    <div class="gd-rows">'
        + (place.address ? row('pin', '<span>' + escapeHtml(place.address) + '</span>') : '')
        + (place.phone ? row('phone', '<a href="' + D.telHref(place.phone) + '" dir="ltr">' + escapeHtml(place.phone) + '</a>') : '')
        + (place.hours ? row('clock', '<span>' + escapeHtml(place.hours) + '</span>') : '')
        + '    </div>'
        + '    <div class="gd-actions">'
        + '      <a class="gd-btn is-primary" href="' + D.googleMapsUrl(place) + '" target="_blank" rel="noopener">' + ic('external', 14) + ' افتح في خرائط جوجل</a>'
        + '      <a class="gd-btn" href="' + D.googleMapsDirections(place) + '" target="_blank" rel="noopener">' + ic('route', 14) + ' الاتجاهات</a>'
        + (place.phone ? '<a class="gd-btn" href="' + D.telHref(place.phone) + '">' + ic('phone', 14) + ' اتصل</a>' : '')
        + '    </div>'
        + '  </div>'
        + '</article>';
}

function row(icon, inner) {
    return '<div class="gd-row">' + ic(icon, 14) + inner + '</div>';
}

function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escapeAttr(value) { return escapeHtml(value); }

/* ---------------------------------------------------------------- render */
function render() {
    destroyMap();
    const route = parseRoute();
    if (route.name === 'gov') renderGov(route.gov);
    else if (route.name === 'unit') renderUnit(route.gov, route.unit);
    else renderHome();
    bindGlobal();
}

function bindGlobal() {
    rootEl.querySelectorAll('[data-goto]').forEach(function (el) {
        el.addEventListener('click', function () { go(el.getAttribute('data-goto')); });
    });
    rootEl.querySelectorAll('a[href^="#/"]').forEach(function (el) {
        el.addEventListener('click', function (event) {
            event.preventDefault();
            go(el.getAttribute('href').replace(/^#/, ''));
        });
    });
}

export async function mount(el) {
    rootEl = el;
    rootEl.setAttribute('dir', 'rtl');
    render();
    window.addEventListener('hashchange', function () {
        openPlaceId = null;
        unitQuery = '';
        unitCat = 'all';
        sheetOpen = false;
        render();
    });
    if (CONFIG.sheetApiUrl) {
        await D.loadPlaces();
        openPlaceId = null;
        render();
    }
    return rootEl;
}

export function boot() {
    const el = document.getElementById('gd-root');
    if (el) mount(el);
}
