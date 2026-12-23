/* ==========================================================================
   map.js — خرائط Leaflet مع بديل متجهي عند تعذّر تحميل بلاطات OpenStreetMap
   ========================================================================== */

import * as L from '../vendor/leaflet.esm.js';

const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">مساهمو OpenStreetMap</a>';

const ICONS = {
    restaurants: '<path d="M6 2v8a2 2 0 0 0 4 0V2M8 10v12M18 2c-1.5 2-2 4-2 6s.5 3 2 3v11"/>',
    gov: '<path d="M3 21h18M4 21V9l8-5 8 5v12M9 21v-6h6v6"/>',
    health: '<path d="M12 3v18M3 12h18"/>',
    education: '<path d="M3 7l9-4 9 4-9 4-9-4zM7 10v6c0 1.5 2.5 3 5 3s5-1.5 5-3v-6"/>',
    leisure: '<path d="M12 3l2.5 5.5L20 11l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-2.5z"/>',
    services: '<path d="M14.5 3.5a4 4 0 0 0 5 5L11 17l-4 4-4-4 4-4z"/>',
};

export function pinSvg(cat) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
        + (ICONS[cat] || ICONS.services) + '</svg>';
}

// shape = [ polygon, polygon, ... ]; polygon = [ ring, ring, ... ]; ring = [[lon,lat], ...]
function shapeToPolygons(shape) {
    return (shape || []).map(function (polygon) {
        return polygon.map(function (ring) {
            return ring.map(function (p) { return [p[1], p[0]]; });
        });
    });
}

export function shapeBounds(shape) {
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    (shape || []).forEach(function (polygon) {
        polygon.forEach(function (ring) {
            ring.forEach(function (p) {
                if (p[1] < minLat) minLat = p[1];
                if (p[1] > maxLat) maxLat = p[1];
                if (p[0] < minLng) minLng = p[0];
                if (p[0] > maxLng) maxLng = p[0];
            });
        });
    });
    if (minLat === 90) return null;
    return [[minLat, minLng], [maxLat, maxLng]];
}

// طبقة بلاطات بتجيب الصورة كـ blob — بتشتغل جوه صفحات محمية بـ CSP بتمنع صور خارجية
const BlobTileLayer = L.TileLayer.extend({
    createTile: function (coords, done) {
        const tile = document.createElement('img');
        tile.alt = '';
        tile.setAttribute('role', 'presentation');
        let url;
        try { url = this.getTileUrl(coords); } catch (error) { done(error, tile); return tile; }
        fetch(url, { mode: 'cors', credentials: 'omit' })
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.blob();
            })
            .then(function (blob) {
                const objectUrl = URL.createObjectURL(blob);
                tile.onload = function () { URL.revokeObjectURL(objectUrl); done(null, tile); };
                tile.onerror = function () { done(new Error('decode'), tile); };
                tile.src = objectUrl;
            })
            .catch(function (error) { done(error, tile); });
        return tile;
    },
});

export function createMap(el, options) {
    const opts = options || {};
    const map = L.map(el, {
        zoomControl: !opts.compact,
        attributionControl: true,
        scrollWheelZoom: false,
        zoomSnap: 0.5,
        zoomDelta: 0.5,
        minZoom: 4,
        maxZoom: 18,
        preferCanvas: true,
        dragging: !L.Browser.mobile ? true : true,
    });

    const state = {
        map: map,
        tiles: null,
        vector: false,
        base: null,
        pins: {},
        markers: [],
        onPinSelect: null,
    };

    const vectorLayer = L.layerGroup().addTo(map);
    state.base = vectorLayer;

    function drawVectorBase() {
        vectorLayer.clearLayers();
        const b = opts.boundaries || {};
        const activeGov = opts.activeGov || null;
        const govs = b.govs || {};
        Object.keys(govs).forEach(function (code) {
            const isActive = code === activeGov;
            shapeToPolygons(govs[code]).forEach(function (rings) {
                vectorLayer.addLayer(L.polygon(rings, {
                    color: isActive ? '#0b4f45' : '#cdbfa4',
                    weight: isActive ? 1.6 : 1,
                    fillColor: isActive ? '#dfeae5' : '#efe6d3',
                    fillOpacity: isActive ? 0.95 : 0.85,
                    interactive: false,
                }));
            });
        });
        if (opts.activeUnit) {
            const u = (opts.unitCenter || null);
            if (u) {
                [[2400, .05], [1600, .07], [1000, .09], [560, .12]].forEach(function (r) {
                    vectorLayer.addLayer(L.circle(u, {
                        radius: r[0], stroke: false, fillColor: '#b99a63',
                        fillOpacity: r[1], interactive: false,
                    }));
                });
            }
        }
        const units = opts.activeUnit ? {} : (b.units || {});
        Object.keys(units).forEach(function (uid) {
            const isActive = uid === opts.activeUnit;
            shapeToPolygons(units[uid]).forEach(function (rings) {
                vectorLayer.addLayer(L.polygon(rings, {
                    color: isActive ? '#0e6b5c' : '#dbcfb6',
                    weight: isActive ? 1.6 : 0.8,
                    dashArray: isActive ? null : '3 4',
                    fillColor: isActive ? '#d6e7e1' : '#eee5d2',
                    fillOpacity: isActive ? 0.85 : 0.5,
                    interactive: false,
                }));
            });
        });
    }

    function useVector(reason) {
        if (state.vector) return;
        state.vector = true;
        if (state.tiles) { map.removeLayer(state.tiles); state.tiles = null; }
        drawVectorBase();
        el.classList.add('is-vector');
        el.setAttribute('data-map-mode', 'vector');
        if (typeof opts.onModeChange === 'function') opts.onModeChange('vector', reason);
    }

    const tileOptions = { attribution: OSM_ATTR, maxZoom: 19, detectRetina: false, crossOrigin: true };
    let triedBlob = false;

    function attach(layer, onFail) {
        let ok = 0, err = 0;
        layer.on('tileload', function () { ok += 1; });
        layer.on('tileerror', function () { err += 1; if (ok === 0 && err >= 2) onFail(); });
        layer.addTo(map);
        state.tiles = layer;
        window.setTimeout(function () { if (ok === 0) onFail(); }, 2800);
    }

    function tryBlob() {
        if (triedBlob) { useVector('tiles-unavailable'); return; }
        triedBlob = true;
        if (state.tiles) { map.removeLayer(state.tiles); state.tiles = null; }
        attach(new BlobTileLayer(OSM_URL, tileOptions), function () { useVector('tiles-unavailable'); });
    }

    if (opts.mode === 'vector') {
        useVector('forced');
    } else if (!opts.noTiles) {
        attach(L.tileLayer(OSM_URL, tileOptions), tryBlob);
    } else {
        useVector('disabled');
    }

    state.useVector = useVector;
    state.redraw = drawVectorBase;

    return state;
}

export function fitBounds(mapState, bounds, padding) {
    if (!bounds) return;
    mapState.map.fitBounds(bounds, { padding: padding || [24, 24] });
}

export function fitToPoints(mapState, points, opts) {
    if (!points || !points.length) return false;
    const o = opts || {};
    const lats = points.map(function (p) { return p[0]; });
    const lngs = points.map(function (p) { return p[1]; });
    if (lats.length === 1) {
        mapState.map.setView(points[0], 14, { animate: false });
        return true;
    }
    mapState.map.fitBounds([[Math.min.apply(null, lats), Math.min.apply(null, lngs)],
        [Math.max.apply(null, lats), Math.max.apply(null, lngs)]], {
        paddingTopLeft: [o.padX || 60, o.padTop || 70],
        paddingBottomRight: [o.padX || 60, o.padBottom || 80],
        maxZoom: o.maxZoom || 15,
    });
    return true;
}

export function setView(mapState, center, zoom) {
    mapState.map.setView(center, zoom, { animate: false });
}

export function addGovTargets(mapState, govs, onPick) {
    const group = L.layerGroup().addTo(mapState.map);
    govs.forEach(function (g) {
        const parts = shapeToPolygons(g.shape).map(function (rings) {
            const poly = L.polygon(rings, {
                color: '#b9ab8f',
                weight: g.hasData ? 1.2 : 1,
                fillColor: g.hasData ? '#0e6b5c' : '#ffffff',
                fillOpacity: g.hasData ? 0.5 : 0.22,
            }).addTo(group);
            poly.on('mouseover', function () { poly.setStyle({ fillOpacity: 0.82, color: '#0b4f45', weight: 2 }); });
            poly.on('mouseout', function () {
                poly.setStyle({ fillOpacity: g.hasData ? 0.5 : 0.22, color: '#b9ab8f', weight: g.hasData ? 1.2 : 1 });
            });
            poly.on('click', function () { onPick(g.id); });
            poly.bindTooltip(g.name, { className: 'gd-tip', sticky: true, direction: 'top' });
            return poly;
        });
        g.parts = parts;
    });
    mapState.govGroup = group;
    return group;
}

export function addPins(mapState, places, categories, onSelect) {
    const map = mapState.map;
    if (mapState.pinGroup) { map.removeLayer(mapState.pinGroup); }
    if (mapState.clusterGroup) { map.removeLayer(mapState.clusterGroup); }
    if (mapState.clusterBound) { map.off('zoomend moveend', mapState.clusterBound); }

    const group = L.layerGroup().addTo(map);
    const clusters = L.layerGroup().addTo(map);
    const colorOf = {};
    categories.forEach(function (c) { colorOf[c.id] = c.color; });

    mapState.pinGroup = group;
    mapState.clusterGroup = clusters;
    mapState.pins = {};
    mapState.markerList = [];

    places.forEach(function (p) {
        const icon = L.divIcon({
            className: 'gd-pin-wrap',
            html: '<div class="gd-pin" style="background:' + (colorOf[p.cat] || '#475569') + '">' + pinSvg(p.cat) + '</div>',
            iconSize: [27, 27],
            iconAnchor: [13.5, 13.5],
        });
        const m = L.marker([p.lat, p.lng], { icon: icon, title: p.name, riseOnHover: true });
        m.bindTooltip(p.name, { className: 'gd-tip', direction: 'top', offset: [0, -12] });
        m.on('click', function () { onSelect(p.id); });
        mapState.pins[p.id] = m;
        mapState.markerList.push({ place: p, marker: m });
    });

    function recluster() {
        const zoom = map.getZoom();
        const buckets = {};
        const order = [];
        mapState.markerList.forEach(function (item) {
            const px = map.project([item.place.lat, item.place.lng], zoom);
            const key = Math.round(px.x / 24) + ':' + Math.round(px.y / 24);
            if (!buckets[key]) { buckets[key] = []; order.push(key); }
            buckets[key].push(item);
        });
        group.clearLayers();
        clusters.clearLayers();
        order.forEach(function (key) {
            const bucket = buckets[key];
            const solo = bucket.length < 5 || (mapState.activeId && bucket.some(function (i) { return i.place.id === mapState.activeId; }));
            if (solo) {
                bucket.forEach(function (item) { group.addLayer(item.marker); });
                return;
            }
            let lat = 0, lng = 0;
            bucket.forEach(function (item) { lat += item.place.lat; lng += item.place.lng; });
            lat /= bucket.length; lng /= bucket.length;
            const cm = L.marker([lat, lng], {
                icon: L.divIcon({
                    className: 'gd-cluster-wrap',
                    html: '<div class="gd-cluster">' + bucket.length + '</div>',
                    iconSize: [34, 34],
                    iconAnchor: [17, 17],
                }),
                zIndexOffset: 600,
            });
            cm.on('click', function () { map.setView([lat, lng], Math.min(zoom + 2, 17), { animate: true }); });
            clusters.addLayer(cm);
        });
    }

    mapState.clusterBound = recluster;
    map.on('zoomend moveend', recluster);
    recluster();
    return group;
}

export function highlightPin(mapState, id) {
    mapState.activeId = id;
    if (mapState.clusterBound) mapState.clusterBound();
    Object.keys(mapState.pins).forEach(function (k) {
        const el = mapState.pins[k].getElement();
        if (!el) return;
        const dot = el.querySelector('.gd-pin');
        if (dot) dot.classList.toggle('is-active', k === id);
    });
}

export function clearGroup(mapState, key) {
    if (mapState[key]) {
        mapState.map.removeLayer(mapState[key]);
        mapState[key] = null;
    }
}

export { L };
