server {
    server_name erp.zetaclantech.com;
    http2 on;

    rewrite ^/qapp$ /qapps permanent;

    # POS terminal is /apps-only (optimistic pos-terminal.js); the /qapps Quasar SPA strips that
    # JS and round-trips every product tap. Bounce any /qapps POS-terminal URL to the identical
    # /apps URL at the proxy, so a kiosk bookmarked to /qapps never even loads the slow SPA shell
    # (no client-side hop). Path + query string are preserved; /apps is unaffected.
    location ^~ /qapps/zenith/pos/Terminal {
        rewrite ^/qapps(/.*)$ https://$host/apps$1 permanent;
    }

    # Security headers (defined once, included in all locations via snippets)
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # File upload limit
    client_max_body_size 50m;

    # Login rate limiting
    location = /Login {
        limit_req zone=login burst=3 nodelay;

        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        # Repeat security headers
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    # Signup rate limiting
    location = /signup {
        limit_req zone=login burst=3 nodelay;

        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    # Zenith theme CSS - short cache for updates
    location = /zenithstatic/css/zenith-theme-v4.css {
        proxy_pass http://moqui_static;
        proxy_next_upstream error timeout http_500 http_502;
        proxy_next_upstream_tries 2;
        proxy_hide_header Set-Cookie;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        expires 1h;
        add_header Cache-Control "public, must-revalidate";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    # Public website intake. Relay the browser origin to the form's own check without
    # forwarding session credentials or extending the authenticated app's CORS policy.
    location = /WebForm {
        client_max_body_size 16k;
        client_body_timeout 10s;
        proxy_request_buffering on;
        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_pass_request_headers off;
        proxy_set_header Host $host;
        proxy_set_header Accept $http_accept;
        proxy_set_header Content-Type $http_content_type;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Zenith-WebForm-Origin $http_origin;
        proxy_set_header Connection "";
        proxy_hide_header Set-Cookie;
        proxy_read_timeout 30s;
        access_log off;
    }

    # Bound API JSON before Moqui materializes the body (including chunked requests).
    location ~ ^/(WaApi|WaMcp)(/|$) {
        client_max_body_size 32k;
        client_body_timeout 10s;
        proxy_request_buffering on;
        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_read_timeout 30s;
    }

    # Static asset caching - versioned assets
    location ~* \.(js|css|woff2?|ttf|eot|otf)$ {
        proxy_pass http://moqui_static;
        proxy_next_upstream error timeout http_500 http_502;
        proxy_next_upstream_tries 2;
        proxy_hide_header Set-Cookie;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        expires 1y;
        add_header Cache-Control "public, immutable";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        access_log off;
    }

    # Vue single-file components (.qvue/.vue) — ZE-INV-018.
    # These are STATIC UI assets loaded in bulk by httpVueLoader during SPA boot, but
    # the js/css regex above does NOT match them, so without this block they fall into
    # `location /` and are rate-limited by `limit_req zone=general` (30r/s, burst 50).
    # A single /qapps boot fetches many components in one burst -> trips the limit ->
    # nginx returns 503 (intermittent, seen on ActiveOrgNav.qvue), which the app then
    # surfaces as a scary "contact support" toast. Serve them like other static assets
    # (NO rate limit). Their URLs carry no ?v cache-bust, so revalidate rather than pin
    # immutable-1y (avoid the year-long-stale trap the sw.js block below warns about).
    location ~* \.(qvue|vue)$ {
        proxy_pass http://moqui_static;
        proxy_next_upstream error timeout http_500 http_502;
        proxy_next_upstream_tries 2;
        proxy_hide_header Set-Cookie;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        expires 1h;
        add_header Cache-Control "public, must-revalidate";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        access_log off;
    }

    # Image and icon caching
    location ~* \.(png|jpg|jpeg|gif|ico|svg|webp)$ {
        proxy_pass http://moqui_backend;
        proxy_hide_header Set-Cookie;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        expires 30d;
        add_header Cache-Control "public";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        access_log off;
    }

    # Manifest - short cache
    location = /manifest.json {
        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        expires 1h;
        add_header Cache-Control "public";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    # Service worker - never cache. The POS SW is served by Moqui at /apps/zenith/pos/sw.js;
    # WITHOUT this exact-match block it falls into the `~* \.(js|...)$` regex above and gets
    # `Cache-Control: immutable, max-age=1y` -> Cloudflare + browsers pin a stale sw.js for a
    # YEAR and SW updates can never ship. An exact (`=`) match outranks the regex. A SW script
    # MUST revalidate every load; no-store also keeps Cloudflare from edge-caching it.
    # (Old speculative path was /static/sw.js, which Moqui never served.)
    location = /apps/zenith/pos/sw.js {
        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        expires -1;
        add_header Cache-Control "no-cache, no-store, must-revalidate";
        add_header Service-Worker-Allowed "/";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    # Legacy root-scoped service worker retirement (ZE-CONTACTS-025 f/u).
    # /sw.js and /static/sw.js used to serve a ROOT-scoped SW ("zetaerp-v6", scope /) that still
    # controls old browsers app-wide (intercepting the shell + org-context: userOrgInfo /
    # ActiveOrgNav.qvue / saasConfig). No current code registers it, but a SW runs until unregistered.
    # These blocks serve a tiny self-unregistering TOMBSTONE instead: a browser doing its SW update
    # check fetches this, installs it, and on activate it clears caches + unregisters itself + reloads
    # its clients -> the stale SW is gone. Served no-store so Cloudflare/browsers never pin it (WITHOUT
    # an exact-match block these fall into `~* \.(js|...)$` -> `immutable, max-age=1y`, the exact trap
    # that pinned this SW for a year). The exact (`=`) match also short-circuits before the orphan
    # framework file at base-component/webroot/.../static/sw.js is ever reached. Page-side belt-and-
    # suspenders: /zenithstatic/js/sw-reaper.js (unregisters any non-POS SW on every page load).
    location = /sw.js {
        default_type application/javascript;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header Service-Worker-Allowed "/" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        return 200 "self.addEventListener('install',function(){self.skipWaiting()});self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(c){return c.indexOf('zetaerp')===0}).map(function(c){return caches.delete(c)}))}).then(function(){return self.registration.unregister()}).then(function(){return self.clients.matchAll()}).then(function(cs){cs.forEach(function(c){c.navigate&&c.navigate(c.url)})}).catch(function(){}))});";
    }
    location = /static/sw.js {
        default_type application/javascript;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header Service-Worker-Allowed "/" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        return 200 "self.addEventListener('install',function(){self.skipWaiting()});self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(c){return c.indexOf('zetaerp')===0}).map(function(c){return caches.delete(c)}))}).then(function(){return self.registration.unregister()}).then(function(){return self.clients.matchAll()}).then(function(cs){cs.forEach(function(c){c.navigate&&c.navigate(c.url)})}).catch(function(){}))});";
    }

    # Main application
    location / {
        limit_req zone=general burst=50 nodelay;

        proxy_pass http://moqui_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        proxy_read_timeout 300s;
        proxy_connect_timeout 75s;

        # Proxy buffering
        proxy_buffering on;
        proxy_buffer_size 16k;
        proxy_buffers 8 16k;
        proxy_busy_buffers_size 32k;

        # Security headers
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        # Voice billing records on these pages. microphone=() here makes browsers refuse every recording.
        add_header Permissions-Policy "camera=(), microphone=(self), geolocation=(self)" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/erp.zetaclantech.com/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/erp.zetaclantech.com/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot
}

server {
    if ($host = erp.zetaclantech.com) {
        return 301 https://$host$request_uri;
    } # managed by Certbot

    listen 80;
    server_name erp.zetaclantech.com;
    return 404; # managed by Certbot
}
