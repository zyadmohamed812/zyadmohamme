/* ==========================================================================
   data.js — تحميل البيانات من جوجل شيت (Apps Script) أو من البيانات المحلية
   ========================================================================== */

import { governorates } from '../data/governorates.js';
import { units } from '../data/units.js';
import { categories } from '../data/categories.js';
import { places as seedPlaces } from '../data/places.js';
import { boundaries } from '../data/boundaries.js';
import { CONFIG } from '../config.js';

export { governorates, units, categories, boundaries };

export const store = {
    places: seedPlaces.slice(),
    source: 'seed',
    unmatched: 0,
    updated: null,
    error: null,
};

/* ---------------------------------------------------------------- تطبيع الأسماء */
const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;

export function normalizeName(value) {
    return String(value || '')
        .replace(DIACRITICS, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[^\u0621-\u064Aa-zA-Z0-9]/g, '')
        .toLowerCase();
}

const GOV_ALIASES = {};
governorates.forEach(function (g) {
    GOV_ALIASES[normalizeName(g.name)] = g.id;
    GOV_ALIASES[normalizeName('محافظة ' + g.name)] = g.id;
    GOV_ALIASES[normalizeName(g.nameEn)] = g.id;
});

export function govIdByName(name) {
    const key = normalizeName(name);
    if (GOV_ALIASES[key]) return GOV_ALIASES[key];
    const stripped = key.replace(/^(محافظه|محافظة|gov|governorate)/, '');
    return GOV_ALIASES[stripped] || null;
}

export function unitIdByName(name, govId) {
    const key = normalizeName(name);
    if (!key) return null;
    let hit = null;
    units.forEach(function (u) {
        if (govId && u.gov !== govId) return;
        const variants = [u.name, 'مركز ' + u.name, 'مدينة ' + u.name, 'حي ' + u.name];
        variants.forEach(function (v) {
            if (!hit && normalizeName(v) === key) hit = u.id;
        });
    });
    return hit;
}

/* ---------------------------------------------------------------- قراءة الشيت */
function apiUrl() {
    const base = (CONFIG.sheetApiUrl || '').trim();
    if (!base) return '';
    return base + (base.indexOf('?') === -1 ? '?' : '&') + 'action=list';
}

function cleanPhone(value) {
    let p = String(value || '').replace(/[\s\-()]/g, '');
    if (!p) return null;
    if (p.indexOf('+20') === 0) p = '0' + p.slice(3);
    else if (p.indexOf('0020') === 0) p = '0' + p.slice(4);
    else if (p.indexOf('20') === 0 && p.length > 11) p = '0' + p.slice(2);
    return p;
}

export function normalizeRows(rows) {
    const out = [];
    let unmatched = 0;
    (rows || []).forEach(function (row, index) {
        const govId = govIdByName(row.gov || row.governorate || row['المحافظة']);
        const unitId = unitIdByName(row.unit || row.city || row['المدينة'], govId);
        const lat = parseFloat(row.lat != null ? row.lat : row['خط العرض']);
        const lng = parseFloat(row.lng != null ? row.lng : row['خط الطول']);
        const name = String(row.name || row['الاسم'] || '').trim();
        if (!govId || !unitId || !name || isNaN(lat) || isNaN(lng)) { unmatched += 1; return; }
        const cat = String(row.cat || row.category || row['التصنيف'] || '').trim();
        out.push({
            id: 'r' + index,
            name: name,
            cat: catId(cat),
            unit: unitId,
            gov: govId,
            address: String(row.address || row['العنوان'] || '').trim(),
            phone: cleanPhone(row.phone || row['الهاتف']),
            hours: String(row.hours || row['المواعيد'] || '').trim() || null,
            desc: String(row.desc || row['الوصف'] || '').trim(),
            lat: lat,
            lng: lng,
        });
    });
    return { places: out, unmatched: unmatched };
}

export function catId(label) {
    const key = normalizeName(label);
    let hit = null;
    categories.forEach(function (c) {
        const variants = [c.name, c.id];
        if (c.id === 'restaurants') variants.push('مطعم', 'كافيه', 'مقهى', 'كافيتيريا');
        if (c.id === 'gov') variants.push('حكومي', 'مصلحة', 'مصالح');
        if (c.id === 'health') variants.push('مستشفى', 'صيدلية', 'عيادة', 'معمل');
        if (c.id === 'education') variants.push('مدرسة', 'جامعة', 'حضانة');
        if (c.id === 'leisure') variants.push('حديقة', 'نادي');
        if (c.id === 'services') variants.push('خدمة', 'بنك');
        variants.forEach(function (v) {
            const nv = normalizeName(v);
            if (!hit && (nv === key || key.indexOf(nv) === 0)) hit = c.id;
        });
    });
    return hit || 'services';
}

export async function loadPlaces() {
    const url = apiUrl();
    if (!url) {
        store.source = 'seed';
        store.places = seedPlaces.slice();
        return store;
    }
    try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(function () { controller.abort(); }, 9000) : null;
        const response = await fetch(url, {
            cache: 'no-store',
            signal: controller ? controller.signal : undefined,
        });
        if (timer) clearTimeout(timer);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const payload = await response.json();
        if (!payload || payload.ok === false) throw new Error((payload && payload.error) || 'bad payload');
        const parsed = normalizeRows(payload.places || []);
        if (!parsed.places.length) throw new Error('empty');
        store.places = parsed.places;
        store.unmatched = parsed.unmatched;
        store.source = 'sheet';
        store.updated = payload.updated || null;
        store.error = null;
    } catch (error) {
        store.source = 'seed';
        store.places = seedPlaces.slice();
        store.error = String((error && error.message) || error);
    }
    return store;
}

/* ---------------------------------------------------------------- استعلامات */
export function govById(id) {
    return governorates.filter(function (g) { return g.id === id; })[0] || null;
}

export function unitById(id) {
    return units.filter(function (u) { return u.id === id; })[0] || null;
}

export function unitsOf(govId) {
    return units.filter(function (u) { return u.gov === govId; });
}

export function placesOfUnit(unitId) {
    return store.places.filter(function (p) { return p.unit === unitId; });
}

export function placesOfGov(govId) {
    const ids = {};
    unitsOf(govId).forEach(function (u) { ids[u.id] = true; });
    return store.places.filter(function (p) { return ids[p.unit] || p.gov === govId; });
}

export function categoryById(id) {
    return categories.filter(function (c) { return c.id === id; })[0] || categories[5];
}

export function googleMapsUrl(place) {
    return 'https://www.google.com/maps/search/?api=1&query=' + place.lat + ',' + place.lng;
}

export function googleMapsDirections(place) {
    return 'https://www.google.com/maps/dir/?api=1&destination=' + place.lat + ',' + place.lng;
}

export function telHref(phone) {
    return 'tel:' + String(phone || '').replace(/[^\d+]/g, '');
}
