/* ZE-CONTACT-MAP: the Contacts dashboard map and the town list beside it. Everything is served from THIS server, with no
   API key and no outside request:
     - MapLibre GL JS (BSD-3)              /zenithstatic/js/maplibre-gl.js
     - PMTiles protocol (BSD-3)            /zenithstatic/js/pmtiles.js
     - Protomaps basemap style + glyphs    /zenithstatic/js/india-style.js  +  /zenithstatic/fonts/...
     - India vector tiles (OSM/Protomaps)  /zenithstatic/maptiles/india.pmtiles  (single file, z0-11, range-served by
                                           zenithstatic.xml; regenerate it with maptiles/README.md)
   The tile file is baked into the container image and is not in git. Without it (data-tiles="false") the same map draws
   the towns we know on a plain background, so a fresh checkout still works.
   Only this helper is head-loaded; MapLibre (~900KB) loads on the first map. An <img onload> starts each map because
   /qapps strips inline scripts. */
(function () {
  var V = '?v=10', BASE = '/zenithstatic/', FONT = ['NotoSans-Regular'];
  var COLORS = { a: '#016bf7', c: '#277541', s: '#8a4fc0' };
  var loads = {}, maps = [];

  function load(src) {
    return loads[src] || (loads[src] = new Promise(function (done, fail) {
      var css = /\.css$/.test(src), el = document.createElement(css ? 'link' : 'script');
      if (css) { el.rel = 'stylesheet'; el.href = BASE + src + V; } else el.src = BASE + src + V;
      el.onload = done;
      el.onerror = function () { delete loads[src]; fail(new Error('Could not load ' + src)); };
      document.head.appendChild(el);
    }));
  }

  // Names come from users, so the list is built from text nodes, never from HTML.
  function make(tag, cls, parts) {
    var el = document.createElement(tag); if (cls) el.className = cls;
    [].concat(parts == null ? [] : parts).forEach(function (p) { el.append(p); });
    return el;
  }
  function icon(name) { var i = make('span', 'material-icons', name); i.setAttribute('aria-hidden', 'true'); return i; }
  function link(href, text, cls) { var a = make('a', cls, text); a.href = href; return a; }

  function plainStyle(places) {
    var outline = [[77, 35.5], [74.2, 34], [74.5, 32.7], [74, 30.5], [70.5, 28], [71, 24.5], [68.4, 23.7], [69.2, 22.5], [72.6, 21], [72.8, 19], [73.7, 15.5], [74.8, 12.8], [76.2, 10], [77.5, 8.1], [78.8, 9.2], [79.9, 10.3], [80.3, 13.1], [80.3, 15.9], [83.3, 17.7], [84.8, 19.3], [86.6, 20.3], [87.5, 21.6], [88.9, 22], [88.2, 24.2], [89.9, 25.2], [91.8, 24.3], [93.2, 23], [94.2, 24.5], [95.3, 27.2], [96.5, 28.3], [94.5, 29], [92, 27.7], [88.9, 27.2], [84, 28], [81, 30.3], [79, 31.2], [78.7, 32.6], [78.5, 34], [77, 35.5]];
    return { version: 8, glyphs: location.origin + BASE + 'fonts/{fontstack}/{range}.pbf',
      sources: { india: { type: 'geojson', data: { type: 'Polygon', coordinates: [outline] } },
        places: { type: 'geojson', data: points(places.map(function (p) { return { lng: p[2], lat: p[1], name: p[0] }; })) } },
      layers: [{ id: 'back', type: 'background', paint: { 'background-color': '#f4f3ef' } },
        // The outline is rough, so it goes away once the map is close enough to show that.
        { id: 'india', type: 'fill', source: 'india', maxzoom: 5.5, paint: { 'fill-color': '#e6ecdf' } },
        { id: 'place-dots', type: 'circle', source: 'places', minzoom: 5.5, paint: { 'circle-radius': 2.5, 'circle-color': '#98a2b3' } },
        { id: 'place-names', type: 'symbol', source: 'places', minzoom: 5.5, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.6 }, paint: { 'text-color': '#667085', 'text-halo-color': '#f4f3ef', 'text-halo-width': 1.5 } }] };
  }
  function points(list) {
    return { type: 'FeatureCollection', features: list.map(function (p) { return { type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }; }) };
  }

  window.zContactMap = function (img) {
    var box = img.closest('[data-contact-map]');
    if (!box || box.zMap) return;
    box.zMap = true;
    var read = function (name) { return JSON.parse(box.getAttribute('data-' + name) || 'null'); };
    var towns = read('towns'), home = read('home'), noTown = read('no-town'), root = box.dataset.root;
    var list = box.querySelector('.zc-towns'), canvas = box.querySelector('.zc-map-canvas');
    var kind = 'a', open = null, map = null, placed = towns.filter(function (t) { return t.lat != null; });
    var type = function () { return { a: '', c: '&contactTypeFilter=customer', s: '&contactTypeFilter=supplier' }[kind]; };
    var find = function (town) { return towns.filter(function (t) { return t.k === town; })[0]; };

    function drawList() {
      var shown = towns.filter(function (t) { return t[kind] > 0; }).sort(function (a, b) { return b[kind] - a[kind] || a.n.localeCompare(b.n); });
      var rows = [];
      if (open) {
        var town = find(open), back = make('button', 'zc-back', [icon('arrow_back'), 'All towns']), people = make('ul', 'zc-people');
        back.type = 'button';
        town.p.filter(function (p) { return kind === 'a' || p[kind]; }).slice(0, 5).forEach(function (p) {
          var mark = make('em', 'zc-avatar' + (p.c ? '' : ' is-supplier'), p.n.split(/\s+/).slice(0, 2).map(function (w) { return Array.from(w)[0] || ''; }).join('').toUpperCase());
          mark.setAttribute('aria-hidden', 'true');
          var row = make('li', '', [mark, make('p', '', [link(root + 'ContactProfile?partyId=' + encodeURIComponent(p.id), p.n), make('small', '', p.c && p.s ? 'Customer and supplier' : p.c ? 'Customer' : 'Supplier')])]);
          if (p.p) { var call = link('tel:+' + p.p, [icon('call'), make('span', '', 'Call')], 'zc-reach'); call.setAttribute('aria-label', 'Call ' + p.n); row.append(call); }
          people.append(row);
        });
        rows.push(back, make('h3', '', town.n), people, make('p', 'zc-towns-foot', link(root + 'FindContact?pick=town&town=' + encodeURIComponent(town.k) + type(), 'View all ' + town[kind])));
      } else {
        shown.forEach(function (t) {
          var fill = make('u'); fill.style.width = t[kind] * 100 / shown[0][kind] + '%';
          var row = make('button', 'zc-town', [make('span', '', t.lat == null ? [t.n, make('small', '', 'Not on the map')] : t.n), make('b', '', String(t[kind])), make('i', '', fill)]);
          row.type = 'button'; row.dataset.town = t.k; rows.push(row);
        });
        if (!shown.length) rows.push(make('p', 'zc-empty', 'Add a town to a contact’s address to see it here.'));
        if (noTown[kind]) rows.push(make('p', 'zc-towns-foot', [make('span', '', noTown[kind] + (noTown[kind] === 1 ? ' has' : ' have') + ' no town'), link(root + 'FindContact?pick=noTown' + type(), 'Add')]));
      }
      list.replaceChildren.apply(list, rows);
    }
    function bubbles() {
      var on = placed.filter(function (t) { return t[kind] > 0; }), most = Math.max.apply(null, on.map(function (t) { return t[kind]; }).concat(1));
      // Smallest last, so a small town beside a big one stays visible and can be tapped.
      return points(on.sort(function (a, b) { return b[kind] - a[kind]; }).map(function (t) { return { k: t.k, name: t.n, n: t[kind], lat: t.lat, lng: t.lng, r: 11 + 13 * Math.sqrt(t[kind] / most), on: t.k === open }; }));
    }
    function draw() {
      box.dataset.kind = kind;
      box.querySelectorAll('.zc-seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.kind === kind)); });
      drawList();
      if (map && map.getSource('towns')) { map.getSource('towns').setData(bubbles()); map.setPaintProperty('towns', 'circle-color', COLORS[kind]); }
    }
    function choose(town) { open = town; draw(); list.scrollTop = 0; }

    box.addEventListener('click', function (e) {
      var seg = e.target.closest('.zc-seg button'), row = e.target.closest('.zc-town'), was = open;
      if (seg) { kind = seg.dataset.kind; if (open && !find(open)[kind]) open = null; draw(); }
      else if (row) {
        choose(row.dataset.town); list.querySelector('.zc-back').focus();
        var t = find(open); if (map && t.lat != null) map.easeTo({ center: [t.lng, t.lat], duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 });
      } else if (e.target.closest('.zc-back')) { choose(null); [].filter.call(list.querySelectorAll('.zc-town'), function (b) { return b.dataset.town === was; })[0].focus(); }
    });
    draw();

    if (!placed.length && !home) { canvas.append(make('p', 'zc-empty', 'Add a town to your contacts’ addresses to see them on the map.')); return; }
    var tiles = box.dataset.tiles === 'true';
    Promise.all(['css/maplibre-gl.css', 'js/maplibre-gl.js'].concat(tiles ? ['js/pmtiles.js', 'js/india-style.js'] : []).map(load)).then(function () {
      // Quasar replaces the page without a reload; free the maps it left behind.
      maps = maps.filter(function (m) { if (m.getContainer().isConnected) return true; m.remove(); return false; });
      if (!canvas.isConnected) return;
      if (tiles && !window.zPmtiles) { window.zPmtiles = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', window.zPmtiles.tile); }
      // Open on the towns that hold most of the contacts, so one far customer does not shrink them into a heap.
      var bounds = new maplibregl.LngLatBounds(), total = placed.reduce(function (n, t) { return n + t.a; }, 0), seen = 0;
      if (home) bounds.extend([home.lng, home.lat]);
      placed.slice().sort(function (a, b) { return b.a - a.a; }).forEach(function (t) { if (seen < total * 0.8) bounds.extend([t.lng, t.lat]); seen += t.a; });
      map = new maplibregl.Map({ container: canvas, style: tiles ? window.zBuildPmStyle(location.origin) : plainStyle(read('places').filter(function (p) { return !placed.some(function (t) { return t.n === p[0]; }); })),
        bounds: bounds, fitBoundsOptions: { padding: 60, maxZoom: 10 }, maxZoom: 11, minZoom: 3, dragRotate: false, pitchWithRotate: false,
        // One finger or the wheel keeps scrolling the page.
        cooperativeGestures: true, attributionControl: false });
      maps.push(map);
      map.touchZoomRotate.disableRotation();
      if (tiles) map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
      map.addControl(new maplibregl.FullscreenControl(), 'top-left');
      if (home) {
        var pin = make('i', 'zc-pin'), same = placed.some(function (t) { return t.n === home.n; });
        pin.title = 'Your shop, ' + home.n;
        // The pin stands on top of the circle of its own town.
        new maplibregl.Marker({ element: make('div', 'zc-pin-spot', pin), anchor: 'bottom', offset: [0, same ? -26 : -4] }).setLngLat([home.lng, home.lat]).addTo(map);
      }
      map.on('load', function () {
        map.addSource('towns', { type: 'geojson', data: bubbles() });
        map.addLayer({ id: 'towns', type: 'circle', source: 'towns', paint: { 'circle-color': COLORS[kind], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['*', 0.65, ['get', 'r']], 8.5, ['get', 'r']], 'circle-stroke-width': 2.5, 'circle-stroke-color': ['case', ['get', 'on'], '#101828', '#ffffff'] } });
        map.addLayer({ id: 'town-names', type: 'symbol', source: 'towns', layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 13, 'text-justify': 'auto', 'text-padding': 8, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': ['/', ['+', ['get', 'r'], 6], 13], 'symbol-sort-key': ['-', 0, ['get', 'n']] }, paint: { 'text-color': '#101828', 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 } });
        map.addLayer({ id: 'town-counts', type: 'symbol', source: 'towns', layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10.5, 8.5, 13], 'symbol-sort-key': ['-', 0, ['get', 'n']] }, paint: { 'text-color': '#ffffff', 'text-halo-color': '#ffffff', 'text-halo-width': 0.4 } });
        draw();
        box.dataset.ready = 'true';
      });
      map.on('click', 'towns', function (e) { choose(e.features[0].properties.k); });
      map.on('mouseenter', 'towns', function () { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'towns', function () { map.getCanvas().style.cursor = ''; });
    }).catch(function () {
      canvas.replaceChildren(make('p', 'zc-empty', 'The map cannot open on this device. The town list still works.'));
    });
  };
})();
