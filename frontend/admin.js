/* =========================================
   ZEBRA DOMUS INN
   Staff dashboard: sign in, today, bookings, events,
   availability grid, stock, rooms and users.
   Each person sees only what their role may do:
   owner, manager or staff (see backend/utils/permissions.js).
   Talks to /api/admin on the booking server.
========================================= */

(function () {
    "use strict";

    var API = window.ZD_API || "/api";
    var TOKEN_KEY = "zdAdminToken";
    var VIEWS = ["today", "bookings", "events", "availability", "stock", "business", "rooms", "users", "account"];
    // what each section needs ("" = everyone, "a|b" = either)
    var VIEW_NEEDS = {
        today: "bookings.view",
        bookings: "bookings.view",
        events: "bookings.view",
        business: "money.view|sales.record|expenses.record|debts.view",
        availability: "bookings.view",
        stock: "stock.view|requests.make",
        rooms: "rooms.manage",
        users: "users.manage",
        account: ""
    };
    var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var AUTO_REFRESH_MS = 30 * 1000;

    var memoryToken = "";
    var signedIn = false;
    var user = null; /* { _id, name, email, role, permissions, fromEnv } */
    var current = "today";
    var bookingRequest = 0;
    var searchTimer = null;
    var toastTimer = null;

    var state = {
        when: "upcoming",
        status: "all",
        q: "",
        gridFrom: "",
        gridDays: 14,
        occupancy: null,
        selected: null
    };

    function $(id) {
        return document.getElementById(id);
    }

    /* ---------- Small helpers ---------- */

    // Builds elements with textContent only, so guest details are never read as HTML.
    function el(tag, props, children) {
        var node = document.createElement(tag);

        Object.keys(props || {}).forEach(function (key) {
            var value = props[key];

            if (value === null || value === undefined || value === false) return;

            if (key === "className") node.className = value;
            else if (key === "text") node.textContent = value;
            else if (key.indexOf("on") === 0) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? "" : String(value));
        });

        (children || []).forEach(function (child) {
            if (child === null || child === undefined || child === false) return;
            node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
        });

        return node;
    }

    var ICONS = {
        phone: ["M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.8 2z"],
        whatsapp: ["M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z", "M9 9.5c.3 1.8 2.2 3.9 4.4 4.5l1.1-1.1 1.8.8c-.2 1-1 1.7-2 1.7-3 0-6.4-3.4-6.4-6.4 0-1 .7-1.8 1.7-2l.8 1.8z"],
        mail: ["M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z", "M3 7l9 6 9-6"],
        // the stock categories, on the tiles of the item form
        toiletries: ["M10 3h5", "M12 3v4", "M7 11a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z", "M7 13h10"],
        linen: ["M3 6v13", "M3 15h18v4", "M21 15v-3a3 3 0 0 0-3-3h-8v6", "M5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0"],
        drinks: ["M10 2h4", "M10 2v4l-2 3v11a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V9l-2-3V2", "M8 13h8"],
        food: ["M5 3v6a2 2 0 0 0 4 0V3", "M7 3v18", "M17 3c-2 1.2-3 3.6-3 6.5V14h3", "M17 3v18"],
        cleaning: ["M11 3l1.8 4.6L17.5 9.5l-4.7 1.9L11 16l-1.8-4.6L4.5 9.5l4.7-1.9z", "M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"],
        maintenance: ["M14.5 4.2a5 5 0 0 0-4.6 6.6L4 16.7a2 2 0 0 0 2.9 2.9l5.9-5.9a5 5 0 0 0 6.6-4.6l-2.9 2.1-2.8-.5-.5-2.8z"],
        office: ["M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M14 3v4h4", "M9 12h6", "M9 16h6"],
        other: ["M3 7.5L12 3l9 4.5v9L12 21l-9-4.5z", "M3 7.5l9 4.5 9-4.5", "M12 12v9"]
    };

    function icon(name, size) {
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("width", String(size || 16));
        svg.setAttribute("height", String(size || 16));
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");

        ICONS[name].forEach(function (d) {
            var path = document.createElementNS(ns, "path");
            path.setAttribute("d", d);
            svg.appendChild(path);
        });

        return svg;
    }

    function plural(count, one, many) {
        return count + " " + (count === 1 ? one : many);
    }

    function formatRwf(amount) {
        return "RWF " + Number(amount || 0).toLocaleString("en-US");
    }

    function kigaliToday() {
        try {
            return new Intl.DateTimeFormat("en-CA", {
                timeZone: "Africa/Kigali",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).format(new Date());
        } catch (error) {
            return new Date().toISOString().slice(0, 10);
        }
    }

    function dayDate(text) {
        return new Date(text + "T00:00:00Z");
    }

    function addDays(text, days) {
        var date = dayDate(text);
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
    }

    function formatDay(text, options) {
        var opts = options || { weekday: "short", day: "numeric", month: "short" };
        opts.timeZone = "UTC";
        return dayDate(text).toLocaleDateString("en-GB", opts);
    }

    function stayDay(text) {
        var opts = { weekday: "short", day: "numeric", month: "short" };
        if (text.slice(0, 4) !== kigaliToday().slice(0, 4)) opts.year = "numeric";
        return formatDay(text, opts);
    }

    function bookedAt(iso) {
        try {
            return new Date(iso).toLocaleString("en-GB", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Africa/Kigali"
            });
        } catch (error) {
            return "";
        }
    }

    function telHref(phone) {
        return "tel:" + String(phone || "").replace(/[^\d+]/g, "");
    }

    /* WhatsApp needs the full international number without "+".
       Rwandan numbers written as 07XX XXX XXX become 2507XXXXXXXX. */
    function whatsappNumber(phone) {
        var digits = String(phone || "").replace(/\D/g, "");

        if (digits.indexOf("00") === 0) digits = digits.slice(2);
        if (/^0\d{9}$/.test(digits)) digits = "250" + digits.slice(1);
        else if (/^7\d{8}$/.test(digits)) digits = "250" + digits;

        return digits.length >= 10 ? digits : "";
    }

    /* ---------- Sign-in token (kept for this browser tab only) ---------- */

    function getToken() {
        try {
            return window.sessionStorage.getItem(TOKEN_KEY) || memoryToken;
        } catch (error) {
            return memoryToken;
        }
    }

    function setToken(token) {
        memoryToken = token || "";

        try {
            if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
            else window.sessionStorage.removeItem(TOKEN_KEY);
        } catch (error) {
            /* Private mode: the token stays in memory until the page closes. */
        }
    }

    /* ---------- Talking to the booking server ---------- */

    function AdminError(message, status, waking) {
        this.message = message;
        this.status = status;
        this.waking = Boolean(waking); // the server is starting up; trying again soon will work
    }

    var WAKING_MESSAGE = "The server is starting up after a quiet time. Please wait a moment and try again.";

    async function api(method, path, body) {
        var options = { method: method, headers: {}, cache: "no-store" };
        var token = getToken();

        if (body) {
            options.headers["Content-Type"] = "application/json";
            options.body = JSON.stringify(body);
        }

        if (token) options.headers.Authorization = "Bearer " + token;

        var response;

        try {
            response = await fetch(API + path, options);
        } catch (error) {
            throw new AdminError("Can't reach the booking server. Check the internet connection, then press Refresh.", 0, true);
        }

        var data = null;

        try {
            data = await response.json();
        } catch (error) {
            data = null;
        }

        // Signed out: the session ended, or the account was removed or turned off.
        if (response.status === 401 && path.indexOf("/admin/login") !== 0) {
            var why = data && data.message && data.message !== "Please sign in again."
                ? data.message
                : "You were signed out. Please sign in again.";
            signOut(why);
            throw new AdminError("", 401);
        }

        // Not allowed: what this person may do has probably just changed.
        if (response.status === 403 && path !== "/admin/me") {
            setTimeout(syncMe, 0);
        }

        // Render answers 502/503/504 (a web page, not our JSON) while the server wakes up
        if (!data && [502, 503, 504].indexOf(response.status) >= 0) {
            throw new AdminError(WAKING_MESSAGE, response.status, true);
        }

        if (!response.ok || !data || data.success === false) {
            var message = data && data.message;

            if (!message) {
                message = response.status === 404
                    ? "The booking server isn't connected to this page. Open the admin page from the booking server (for example http://localhost:5000/admin.html)."
                    : "Something went wrong (" + response.status + "). Please try again.";
            }

            var failure = new AdminError(message, response.status);
            failure.code = (data && data.code) || "";
            throw failure;
        }

        return data;
    }

    /* ---------- Messages ---------- */

    function toast(message, isError) {
        var box = $("toast");
        box.textContent = message;
        box.classList.toggle("is-error", Boolean(isError));
        box.classList.add("is-visible");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            box.classList.remove("is-visible");
        }, isError ? 6000 : 3500);
    }

    function showLoadError(error) {
        if (!error || error.status === 401) return;
        var box = $("loadError");
        box.textContent = error.message || "Something went wrong. Please try again.";
        box.hidden = false;
    }

    function clearLoadError() {
        $("loadError").hidden = true;
    }

    function placeholder(container, text, className) {
        container.textContent = "";
        container.appendChild(el("p", { className: className || "loading", text: text }));
    }

    /* ---------- What each role may do ---------- */

    var ROLE_NAMES = { owner: "Owner", manager: "Manager", staff: "Staff" };

    var ROLE_DUTIES = {
        owner: [
            "Record purchases and set monthly budgets",
            "Approve stock count differences",
            "See prices, money reports and the audit log",
            "Change rooms and prices",
            "Add managers and staff",
            "Everything a manager does"
        ],
        manager: [
            "Check purchases into the store",
            "Issue supplies and handle staff requests",
            "Count stock (differences go to the owner for approval)",
            "See and change bookings",
            "Add staff accounts"
        ],
        staff: [
            "Ask for supplies for your department",
            "Confirm when you receive them"
        ]
    };

    function can(key) {
        return Boolean(user && user.permissions && user.permissions.indexOf(key) >= 0);
    }

    // "a|b": either one
    function canAny(needs) {
        return String(needs).split("|").some(function (key) {
            return can(key);
        });
    }

    function isOwner() {
        return Boolean(user && user.role === "owner");
    }

    function allowed(view) {
        var need = VIEW_NEEDS[view];
        if (need === undefined) return false;
        if (need === "") return true;
        return canAny(need);
    }

    // the first section this person may open (My account if none)
    function firstView() {
        for (var i = 0; i < VIEWS.length; i += 1) {
            if (VIEWS[i] !== "account" && allowed(VIEWS[i])) return VIEWS[i];
        }
        return "account";
    }

    function accessKey(person) {
        return person ? person.role + "|" + (person.permissions || []).join(",") : "";
    }

    /* Asks the server what this person may do now, and redraws the
       dashboard if a manager or the owner has changed it. */
    var syncing = null;

    function syncMe() {
        if (!signedIn || syncing) return syncing;

        syncing = api("GET", "/admin/me")
            .then(function (data) {
                var changed = accessKey(data.user) !== accessKey(user);
                applyUser(data.user);

                if (changed) {
                    toast("What you can do here has been changed.");
                    show(viewFromHash(), true);
                }
            })
            .catch(function () {
                /* signed out or offline: handled elsewhere */
            })
            .then(function () {
                syncing = null;
            });

        return syncing;
    }

    /* ---------- Sign in / out ---------- */

    function showSignin(message) {
        signedIn = false;
        user = null;
        $("app").hidden = true;
        $("signin").hidden = false;
        $("stepCard").hidden = true;
        $("stepCard").textContent = "";
        $("signinForm").hidden = false;
        $("password").value = "";
        $("signinMessage").textContent = message || "";
        document.title = "Staff sign-in | Zebra Domus Inn";
        try {
            ($("email").value ? $("password") : $("email")).focus();
        } catch (error) {
            /* ignore */
        }
    }

    /* Show the signed-in person's name, and only the tabs and buttons they may use. */
    function applyUser(nextUser) {
        user = nextUser;
        if (!Array.isArray(user.permissions)) user.permissions = [];

        $("accountName").textContent = user.name;
        $("accountButton").setAttribute("aria-label", "My account: " + user.name);

        document.querySelectorAll("[data-perm]").forEach(function (node) {
            node.hidden = !canAny(node.getAttribute("data-perm"));
        });

        // staff only ask for supplies: call the section Supplies
        var supplies = !can("stock.view");
        document.querySelector('.tab[data-view="stock"] span').textContent = supplies ? "Supplies" : "Stock";
        TITLES.stock = supplies ? "Supplies" : "Stock";

        // no tabs at all: hide the empty tab bar
        document.querySelector(".tabs").hidden = firstView() === "account";
        setUpMore();

        $("brandLink").setAttribute("href", "#" + firstView());
    }

    function showApp(nextUser) {
        applyUser(nextUser);
        signedIn = true;
        signingOut = false;
        $("signin").hidden = true;
        $("app").hidden = false;
        show(viewFromHash(), true);
    }

    /* Signing out starts the page again from clean, so nothing from the
       account stays loaded behind the sign-in screen. The message is kept
       for a moment so the sign-in page can say why. */
    var SIGNOUT_NOTE = "zd-admin-signout-note";
    var signingOut = false;

    function signOut(message) {
        // several requests can fail at the same moment: the first one says why
        if (signingOut) return;
        signingOut = true;
        setToken("");
        signedIn = false;
        forgetActive();

        try {
            window.sessionStorage.setItem(SIGNOUT_NOTE, message || "");
            window.history.replaceState(null, "", window.location.pathname);
            window.location.reload();
        } catch (error) {
            /* storage blocked: at least show the sign-in screen */
        }

        showSignin(message);
    }

    function takeSignoutNote() {
        try {
            var note = window.sessionStorage.getItem(SIGNOUT_NOTE) || "";
            window.sessionStorage.removeItem(SIGNOUT_NOTE);
            return note;
        } catch (error) {
            return "";
        }
    }

    function pause(ms) {
        return new Promise(function (resolve) {
            setTimeout(resolve, ms);
        });
    }

    /* If the server is asleep, keep trying for up to 90 seconds while it wakes,
       instead of failing the first time. */
    async function signInWaiting(email, password, message) {
        var giveUpAt = Date.now() + 90 * 1000;

        for (;;) {
            try {
                return await api("POST", "/admin/login", { email: email, password: password });
            } catch (error) {
                if (!error.waking || Date.now() > giveUpAt) throw error;
                message.textContent = "The server is starting up after a quiet time. This can take up to a minute. Please wait…";
                await pause(4000);
            }
        }
    }

    $("signinForm").addEventListener("submit", async function (event) {
        event.preventDefault();

        var email = $("email");
        var password = $("password");
        var button = $("signinButton");
        var message = $("signinMessage");

        if (!EMAIL_PATTERN.test(email.value.trim())) {
            message.textContent = "Please enter your email address.";
            email.focus();
            return;
        }

        if (!password.value) {
            message.textContent = "Please enter your password.";
            password.focus();
            return;
        }

        button.disabled = true;
        button.textContent = "Signing in…";
        message.textContent = "";

        try {
            var data = await signInWaiting(email.value.trim(), password.value, message);
            password.value = "";
            if (data.step === "code") showCodeStep(data.ticket);
            else if (data.step === "setup") showSetupStep(data.ticket);
            else enterDashboard(data);
        } catch (error) {
            message.textContent = error.message;
            password.select();
        } finally {
            button.disabled = false;
            button.textContent = "Sign in";
        }
    });

    $("signoutButton").addEventListener("click", function () {
        signOut("You have signed out.");
    });

    /* ---------- Two-step sign-in ----------
       After the password: the 6-digit code from the authenticator app on the
       phone (or a backup code), or, for the owner the first time, setting it up.
       The same setup and backup-code screens are used in My account. */

    function brandBadge() {
        return el("span", { className: "brand-badge" }, [
            el("img", { src: "images/logo/zebra-domus-logo-white.png", alt: "Zebra Domus Inn", width: "90", height: "38" })
        ]);
    }

    // The QR code the app scans, drawn as an SVG (vendor/qrcode.js works out the squares)
    function qrPicture(textValue) {
        if (typeof window.qrcode !== "function") {
            return el("p", { className: "muted", text: "The QR code couldn't be drawn. Use the key below instead." });
        }
        var ns = "http://www.w3.org/2000/svg";
        var qr = window.qrcode(0, "M");
        qr.addData(textValue);
        qr.make();

        var count = qr.getModuleCount();
        var margin = 4;
        var size = count + margin * 2;
        var squares = "";
        for (var row = 0; row < count; row += 1) {
            for (var col = 0; col < count; col += 1) {
                if (qr.isDark(row, col)) squares += "M" + (col + margin) + " " + (row + margin) + "h1v1h-1z";
            }
        }

        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 " + size + " " + size);
        svg.setAttribute("width", "196");
        svg.setAttribute("height", "196");
        svg.setAttribute("shape-rendering", "crispEdges");
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "QR code to scan with the authenticator app");
        var back = document.createElementNS(ns, "rect");
        back.setAttribute("width", String(size));
        back.setAttribute("height", String(size));
        back.setAttribute("fill", "#FFFFFF");
        var marks = document.createElementNS(ns, "path");
        marks.setAttribute("d", squares);
        marks.setAttribute("fill", "#111111");
        svg.appendChild(back);
        svg.appendChild(marks);
        return svg;
    }

    function codeInput(id) {
        return el("input", {
            id: id, type: "text", inputmode: "numeric", autocomplete: "one-time-code",
            maxlength: "6", spellcheck: "false", autocapitalize: "none", className: "code-input"
        });
    }

    function cleanCode(value) {
        return String(value || "").replace(/\s/g, "");
    }

    /* Setting up: install the app, scan the QR code, type the first code.
       options: { idPrefix, start(), confirm(code), onDone(data) } */
    function twoStepSetup(container, options) {
        var p = options.idPrefix;
        var qrBox = el("div", { className: "setup-qr", text: "Preparing your QR code…" });
        var key = el("code", { className: "setup-key" });
        var account = el("span");
        var input = codeInput(p + "Code");
        var message = el("p", { className: "form-message", role: "alert" });
        var go = el("button", { type: "submit", className: "btn btn-primary btn-block", text: "Turn on two-step sign-in", disabled: true });

        var form = el("form", { className: "step-form", novalidate: true }, [
            el("label", { for: p + "Code", text: "6-digit code from the app" }),
            input,
            message,
            go
        ]);

        container.appendChild(el("ol", { className: "setup-steps" }, [
            el("li", {}, [
                el("strong", { text: "Install an authenticator app on your phone." }),
                el("span", { text: "Google Authenticator or Microsoft Authenticator: free from the Play Store or the App Store." })
            ]),
            el("li", {}, [
                el("strong", { text: "In the app, add an account and scan this QR code." }),
                qrBox,
                el("details", { className: "setup-manual" }, [
                    el("summary", { text: "Can't scan it? Type a key instead" }),
                    el("p", {}, ["In the app choose \"Enter a setup key\". Account: ", account, ". Key: ", key, ". Type: time-based."])
                ])
            ]),
            el("li", {}, [
                el("strong", { text: "Type the 6-digit code the app shows for Zebra Domus Inn." }),
                el("span", { text: "The code changes every 30 seconds." }),
                form
            ])
        ]));

        options.start().then(function (data) {
            qrBox.textContent = "";
            qrBox.appendChild(qrPicture(data.link));
            key.textContent = data.secret.replace(/(.{4})/g, "$1 ").trim();
            account.textContent = "Zebra Domus Inn (" + data.account + ")";
            go.disabled = false;
        }).catch(function (error) {
            qrBox.textContent = "";
            message.textContent = error.message || "Something went wrong. Please try again.";
        });

        form.addEventListener("submit", async function (event) {
            event.preventDefault();
            var code = cleanCode(input.value);
            if (!/^\d{6}$/.test(code)) {
                message.textContent = "Please type the 6 digits the app shows.";
                input.focus();
                return;
            }
            go.disabled = true;
            message.textContent = "Checking…";
            try {
                var data = await options.confirm(code);
                message.textContent = "";
                options.onDone(data);
            } catch (error) {
                message.textContent = error.message;
                input.select();
                go.disabled = false;
            }
        });

        return input;
    }

    /* The 8 backup codes, shown once. options: { idPrefix, codes, email, onDone, doneText } */
    function backupCodesScreen(container, options) {
        container.textContent = "";
        var check = el("input", { type: "checkbox", id: options.idPrefix + "Saved" });
        var done = el("button", { type: "button", className: "btn btn-primary btn-block", text: options.doneText || "Continue", disabled: true });
        var copied = el("p", { className: "form-message", role: "status" });

        var fileText = [
            "Zebra Domus Inn: backup codes for two-step sign-in",
            "Account: " + (options.email || ""),
            "Made on: " + new Date().toLocaleString("en-GB", { timeZone: "Africa/Kigali" }),
            "",
            "Each code works once, instead of the 6-digit code from the phone.",
            "Keep them away from the phone.",
            ""
        ].concat(options.codes).join("\r\n");

        var copy = el("button", { type: "button", className: "btn btn-ghost btn-small", text: "Copy the codes" });
        var save = el("button", { type: "button", className: "btn btn-ghost btn-small", text: "Download as a file" });

        container.appendChild(el("h2", { className: "codes-title", id: options.idPrefix + "CodesTitle", text: "Save your backup codes" }));
        container.appendChild(el("p", {
            className: "muted",
            text: "If you lose your phone, each code lets you sign in once instead of the 6-digit code. " +
                "Keep them somewhere safe away from your phone: printed and locked in a drawer, or in a password manager. They are shown only now."
        }));
        container.appendChild(el("ol", { className: "backup-codes", "aria-labelledby": options.idPrefix + "CodesTitle" },
            options.codes.map(function (code) { return el("li", {}, [el("code", { text: code })]); })));
        container.appendChild(el("div", { className: "codes-actions" }, [copy, save]));
        container.appendChild(copied);
        container.appendChild(el("label", { className: "check-line", for: options.idPrefix + "Saved" }, [check, " I have saved these codes somewhere safe"]));
        container.appendChild(done);

        copy.addEventListener("click", function () {
            var write = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(fileText) : Promise.reject();
            write.then(function () { copied.textContent = "Copied. Paste them somewhere safe."; })
                .catch(function () { copied.textContent = "Copying isn't allowed here. Please download the file or write the codes down."; });
        });
        save.addEventListener("click", function () {
            var link = el("a", {
                href: URL.createObjectURL(new Blob([fileText], { type: "text/plain;charset=utf-8" })),
                download: "zebra-domus-backup-codes.txt"
            });
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
            copied.textContent = "Downloaded. Move the file somewhere safe, away from this phone or computer if you can.";
        });
        check.addEventListener("change", function () { done.disabled = !check.checked; });
        done.addEventListener("click", options.onDone);
        copy.focus();
    }

    /* ----- at sign-in ----- */

    function stepCard(titleText, introText) {
        var card = $("stepCard");
        card.textContent = "";
        card.appendChild(brandBadge());
        card.appendChild(el("h1", { id: "stepTitle", text: titleText, tabindex: "-1" }));
        if (introText) card.appendChild(el("p", { className: "muted", text: introText }));
        $("signinForm").hidden = true;
        card.hidden = false;
        return card;
    }

    function backToPassword(message) {
        $("stepCard").hidden = true;
        $("stepCard").textContent = "";
        $("signinForm").hidden = false;
        $("signinMessage").textContent = message || "";
        $("password").focus();
    }

    function enterDashboard(data) {
        setToken(data.token);
        $("stepCard").hidden = true;
        $("stepCard").textContent = "";
        $("signinForm").hidden = false;
        markActive(true);
        showApp(data.user);

        if (typeof data.backupCodesLeft === "number" && data.backupCodesLeft <= 2) {
            toast("You have " + plural(data.backupCodesLeft, "backup code", "backup codes") + " left. Make new ones in My account.");
        } else if (data.user && data.user.passwordWeak) {
            toast("Your password is easy to guess. See My account to change it.");
        }
    }

    function showCodeStep(ticket) {
        var card = stepCard("Two-step sign-in", "Open the authenticator app on your phone and type the 6-digit code for Zebra Domus Inn.");
        var backup = false;
        var label = el("label", { for: "signinCode", text: "6-digit code" });
        var input = codeInput("signinCode");
        var message = el("p", { className: "form-message", role: "alert" });
        var go = el("button", { type: "submit", className: "btn btn-primary btn-block", text: "Sign in" });
        var swap = el("button", { type: "button", className: "link-button", text: "Lost your phone? Use a backup code" });
        var back = el("button", { type: "button", className: "link-button", text: "Back" });
        var form = el("form", { className: "step-form", novalidate: true }, [label, input, message, go]);

        card.appendChild(form);
        card.appendChild(el("div", { className: "step-links" }, [swap, back]));
        input.focus();

        swap.addEventListener("click", function () {
            backup = !backup;
            label.textContent = backup ? "Backup code (like k7pq2-mx9ta)" : "6-digit code";
            input.setAttribute("maxlength", backup ? "11" : "6");
            input.setAttribute("inputmode", backup ? "text" : "numeric");
            input.setAttribute("autocomplete", backup ? "off" : "one-time-code");
            swap.textContent = backup ? "Use the code from the app instead" : "Lost your phone? Use a backup code";
            message.textContent = "";
            input.value = "";
            input.focus();
        });
        back.addEventListener("click", function () { backToPassword(""); });

        form.addEventListener("submit", async function (event) {
            event.preventDefault();
            var code = cleanCode(input.value);
            if (backup ? code.replace(/-/g, "").length !== 10 : !/^\d{6}$/.test(code)) {
                message.textContent = backup ? "A backup code has 10 letters and numbers." : "Please type the 6 digits the app shows.";
                input.focus();
                return;
            }
            go.disabled = true;
            go.textContent = "Checking…";
            message.textContent = "";
            try {
                enterDashboard(await api("POST", "/admin/login/code", { ticket: ticket, code: code }));
            } catch (error) {
                if (error.code === "SIGN_IN_AGAIN") {
                    backToPassword(error.message);
                    return;
                }
                message.textContent = error.message;
                input.select();
            } finally {
                go.disabled = false;
                go.textContent = "Sign in";
            }
        });
    }

    function showSetupStep(ticket) {
        var card = stepCard("Set up two-step sign-in",
            "The owner's account needs a second step to sign in: a 6-digit code from your phone. " +
            "Even someone who learns your password can't get in without your phone. You set it up once; it takes about two minutes.");
        var body = el("div", { className: "step-body" });
        var back = el("button", { type: "button", className: "link-button", text: "Not now: back to sign-in" });
        card.appendChild(body);
        card.appendChild(el("div", { className: "step-links" }, [back]));
        back.addEventListener("click", function () { backToPassword(""); });

        twoStepSetup(body, {
            idPrefix: "signinSetup",
            start: function () { return api("POST", "/admin/login/setup", { ticket: ticket }); },
            confirm: function (code) { return api("POST", "/admin/login/setup/confirm", { ticket: ticket, code: code }); },
            onDone: function (data) {
                back.remove();
                backupCodesScreen(body, {
                    idPrefix: "signinSetup",
                    codes: data.backupCodes,
                    email: data.user.email,
                    doneText: "Continue to the dashboard",
                    onDone: function () { enterDashboard(data); }
                });
            }
        });
        $("stepTitle").focus();
    }

    /* ----- in My account ----- */

    function renderTwoStep(left) {
        var two = user.twoStep || { on: false, required: false };
        var status = $("twoStepStatus");
        var actions = $("twoStepActions");
        var body = $("twoStepBody");
        actions.textContent = "";
        body.textContent = "";

        if (two.on) {
            status.textContent = "On. After your password, signing in asks for the code from your phone. Backup codes left: " + left + "." +
                (two.required ? " The owner's account always uses it." : "");
        } else {
            status.textContent = two.required
                ? "Required for your account. You'll be asked to set it up when you next sign in."
                : "Off. Turn it on so that a stolen or guessed password alone can't open your account.";
        }

        function button(textValue, cls, onClick) {
            var b = el("button", { type: "button", className: "btn btn-small " + cls, text: textValue });
            b.addEventListener("click", onClick);
            actions.appendChild(b);
            return b;
        }

        function cancelButton() {
            var b = el("button", { type: "button", className: "btn btn-ghost btn-small", text: "Cancel" });
            b.addEventListener("click", function () { renderTwoStep(left); });
            return b;
        }

        function showCodes(codes) {
            actions.textContent = "";
            backupCodesScreen(body, {
                idPrefix: "account",
                codes: codes,
                email: user.email,
                doneText: "Done",
                onDone: function () { loadAccount().catch(showLoadError); }
            });
        }

        if (!two.on) {
            button("Set up two-step sign-in", "btn-primary", function () {
                actions.textContent = "";
                body.appendChild(cancelButton());
                var input = twoStepSetup(body, {
                    idPrefix: "account",
                    start: function () { return api("POST", "/admin/me/two-step/start"); },
                    confirm: function (code) { return api("POST", "/admin/me/two-step/confirm", { code: code }); },
                    onDone: function (data) {
                        applyUser(data.user);
                        toast("Two-step sign-in is on.");
                        showCodes(data.backupCodes);
                    }
                });
                body.scrollIntoView({ block: "nearest" });
                input.focus();
            });
            return;
        }

        button("Make new backup codes", "btn-ghost", function () {
            actions.textContent = "";
            var input = codeInput("newCodesCode");
            var message = el("p", { className: "form-message", role: "alert" });
            var form = el("form", { className: "step-form two-step-inline", novalidate: true }, [
                el("label", { for: "newCodesCode", text: "6-digit code from the app" }),
                input,
                el("p", { className: "help", text: "Your old backup codes stop working when the new ones are made." }),
                message,
                el("div", { className: "two-step-buttons" }, [
                    el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Make new codes" }),
                    cancelButton()
                ])
            ]);
            body.appendChild(form);
            input.focus();
            form.addEventListener("submit", async function (event) {
                event.preventDefault();
                try {
                    var data = await api("POST", "/admin/me/two-step/backup-codes", { code: cleanCode(input.value) });
                    showCodes(data.backupCodes);
                } catch (error) {
                    message.textContent = error.status === 401 ? "" : error.message;
                    input.select();
                }
            });
        });

        if (!two.required) {
            button("Turn off", "btn-ghost", function () {
                actions.textContent = "";
                var input = el("input", { id: "twoStepOffPassword", type: "password", autocomplete: "current-password", maxlength: "200" });
                var message = el("p", { className: "form-message", role: "alert" });
                var form = el("form", { className: "step-form two-step-inline", novalidate: true }, [
                    el("label", { for: "twoStepOffPassword", text: "Your password, to turn off two-step sign-in" }),
                    input,
                    message,
                    el("div", { className: "two-step-buttons" }, [
                        el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Turn off" }),
                        cancelButton()
                    ])
                ]);
                body.appendChild(form);
                input.focus();
                form.addEventListener("submit", async function (event) {
                    event.preventDefault();
                    try {
                        var data = await api("POST", "/admin/me/two-step/off", { password: input.value });
                        applyUser(data.user);
                        toast("Two-step sign-in is off.");
                        loadAccount().catch(showLoadError);
                    } catch (error) {
                        message.textContent = error.status === 401 ? "" : error.message;
                        input.select();
                    }
                });
            });
        }
    }

    /* ---------- Signing out a screen nobody is using ---------- */

    // A screen left open (reception, a phone on the desk) signs itself out
    // after 15 minutes without anyone touching it, with a one-minute warning.
    var IDLE_MINUTES = 15;
    var IDLE_LIMIT_MS = IDLE_MINUTES * 60 * 1000;
    var IDLE_WARN_MS = 60 * 1000;
    var ACTIVE_KEY = "zd-admin-last-active";
    var lastActive = Date.now();
    var lastSaved = 0;

    function savedActive() {
        try {
            return Number(window.sessionStorage.getItem(ACTIVE_KEY)) || 0;
        } catch (error) {
            return 0;
        }
    }

    function markActive(force) {
        lastActive = Date.now();

        // remembered, so reloading the page doesn't restart the 15 minutes
        if (force === true || lastActive - lastSaved > 5000) {
            lastSaved = lastActive;
            try {
                window.sessionStorage.setItem(ACTIVE_KEY, String(lastActive));
            } catch (error) {
                /* private mode: kept in memory only */
            }
        }

        // The warning closes on the next check (within a second), not here:
        // closing it under a finger would let the tap land on what's behind it.
    }

    function forgetActive() {
        try {
            window.sessionStorage.removeItem(ACTIVE_KEY);
        } catch (error) {
            /* nothing to forget */
        }
    }

    function idleCheck() {
        if (!signedIn) return;

        var left = IDLE_LIMIT_MS - (Date.now() - lastActive);
        var box = $("idleWarning");

        if (left <= 0) {
            signOut("You were signed out because this screen wasn't used for " + IDLE_MINUTES + " minutes. Please sign in again.");
            return;
        }

        if (left <= IDLE_WARN_MS) {
            $("idleText").textContent = "You'll be signed out in " + Math.ceil(left / 1000) +
                " seconds because nobody has used this screen.";
            box.hidden = false;
        } else if (!box.hidden) {
            box.hidden = true;
        }
    }

    // Any touch, click, key or scroll counts as using the screen.
    // (The dashboard refreshing itself doesn't.)
    ["pointerdown", "keydown", "wheel", "touchstart", "scroll", "mousemove"].forEach(function (name) {
        document.addEventListener(name, function () {
            if (signedIn) markActive();
        }, { passive: true, capture: true });
    });

    $("stayButton").addEventListener("click", function () {
        markActive(true);
        $("idleWarning").hidden = true;
    });

    setInterval(idleCheck, 1000);

    /* ---------- Switching sections ---------- */

    function viewFromHash() {
        var view = window.location.hash.replace("#", "");
        if (view === "staff") view = "users"; // its earlier name
        if (view === "debts") { // Debts now lives in Business
            view = "business";
            biz.tab = "debts";
        }
        if (VIEWS.indexOf(view) < 0 || !allowed(view)) return firstView();
        return view;
    }

    var TITLES = { today: "Today", bookings: "Bookings", events: "Events", business: "Business", availability: "Availability", stock: "Stock", rooms: "Rooms", users: "Users", account: "My account" };

    function show(view, first) {
        var changed = view !== current || first;
        current = view;

        // keep the address in step (for example #today when Today isn't allowed)
        if (window.location.hash !== "#" + view && window.history && window.history.replaceState) {
            window.history.replaceState(null, "", "#" + view);
        }

        VIEWS.forEach(function (name) {
            $("view-" + name).hidden = name !== view;
        });

        document.querySelectorAll(".tab, .more-link").forEach(function (tab) {
            if (tab.getAttribute("data-view") === view) tab.setAttribute("aria-current", "page");
            else tab.removeAttribute("aria-current");
        });
        closeMore(false);
        var underMore = document.querySelector('.tabs.has-more .tab[data-more][data-view="' + view + '"]:not([hidden])');
        $("moreTab").classList.toggle("is-current", Boolean(underMore));

        if (view === "account") $("accountButton").setAttribute("aria-current", "page");
        else $("accountButton").removeAttribute("aria-current");

        document.title = TITLES[view] + " | Admin | Zebra Domus Inn";

        if (changed) window.scrollTo(0, 0);

        load(view, false);
    }

    /* ----- Phones: at most five buttons in the bottom bar ----- */
    // With more than five sections, Events, Availability, Rooms and Users go under "More".
    // On a computer all sections stay in the top bar (admin.css hides More there).

    function setUpMore() {
        var bar = document.querySelector(".tabs");
        var visible = Array.prototype.filter.call(bar.querySelectorAll(".tab[data-view]"), function (tab) { return !tab.hidden; });
        var extras = visible.filter(function (tab) { return tab.hasAttribute("data-more"); });
        var useMore = visible.length > 5 && extras.length > 1;
        bar.classList.toggle("has-more", useMore);
        $("moreTab").hidden = !useMore;

        var menu = $("moreMenu");
        menu.textContent = "";
        extras.forEach(function (tab) {
            var link = el("a", { className: "more-link", href: tab.getAttribute("href"), "data-view": tab.getAttribute("data-view") });
            link.appendChild(tab.querySelector("svg").cloneNode(true));
            link.appendChild(el("span", { text: tab.querySelector("span").textContent }));
            if (tab.getAttribute("aria-current") === "page") link.setAttribute("aria-current", "page");
            menu.appendChild(link);
        });
        closeMore(false);
    }

    function openMore() {
        $("moreMenu").hidden = false;
        $("moreTab").setAttribute("aria-expanded", "true");
        var first = $("moreMenu").querySelector('[aria-current="page"]') || $("moreMenu").querySelector("a");
        if (first) first.focus();
    }

    function closeMore(giveFocusBack) {
        var wasOpen = !$("moreMenu").hidden;
        $("moreMenu").hidden = true;
        $("moreTab").setAttribute("aria-expanded", "false");
        if (wasOpen && giveFocusBack) $("moreTab").focus();
    }

    $("moreTab").addEventListener("click", function () {
        if ($("moreMenu").hidden) openMore();
        else closeMore(false);
    });

    $("moreMenu").addEventListener("click", function (event) {
        if (event.target.closest("a")) closeMore(false);
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !$("moreMenu").hidden) {
            event.preventDefault();
            closeMore(true);
        }
    });

    // a tap anywhere else closes it
    document.addEventListener("click", function (event) {
        if ($("moreMenu").hidden) return;
        if (event.target.closest("#moreMenu") || event.target.closest("#moreTab")) return;
        closeMore(false);
    });

    // turning a tablet or widening the window to computer size closes it
    if (window.matchMedia) {
        var wide = window.matchMedia("(min-width: 960px)");
        var onWide = function () { if (wide.matches) closeMore(false); };
        if (wide.addEventListener) wide.addEventListener("change", onWide);
        else if (wide.addListener) wide.addListener(onWide);
    }

    window.addEventListener("hashchange", function () {
        closeSheet(); // going to another section (or Back) closes a big form
        if (signedIn) show(viewFromHash(), false);
    });

    var LOADERS = {
        today: loadToday,
        bookings: loadBookings,
        events: loadEvents,
        business: loadBusiness,
        availability: loadAvailability,
        rooms: loadRooms,
        stock: loadStock,
        users: loadUsers,
        account: loadAccount
    };

    function load(view, quiet) {
        if (!quiet) clearLoadError();

        return LOADERS[view](quiet)
            .then(function () {
                clearLoadError();
            })
            .catch(showLoadError);
    }

    $("refreshButton").addEventListener("click", function () {
        var button = this;
        button.classList.add("is-spinning");
        // first pick up any new permissions, then reload what is on screen
        Promise.resolve(syncMe()).then(function () {
            return load(current, false);
        }).then(function () {
            button.classList.remove("is-spinning");
        });
    });

    /* Stock is only refreshed on its own when nobody is in the middle of
       something there: a form open, a question asked, or typing. */
    function stockCanRefresh() {
        if (sheetIsOpen()) return false;
        if (["items", "requests", "purchases"].indexOf(stock.tab) < 0) return false;
        if (document.querySelector("#view-stock form:not(#budgetForm), #view-stock .confirm-text")) return false;
        var active = document.activeElement;
        if (active && $("view-stock").contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)) return false;
        return true;
    }

    // New bookings, and stock changed by someone else, show up on their own
    // while the page is open.
    setInterval(function () {
        if (!signedIn || document.visibilityState !== "visible") return;
        syncMe();
        if (["rooms", "users", "account"].indexOf(current) >= 0) return;
        if (sheetIsOpen()) return;
        if (current === "stock" && !stockCanRefresh()) return;
        if (document.querySelector(".confirm-text, .doc-form")) return;
        if (current === "events" && document.querySelector("#view-events form")) return;
        if (document.activeElement === $("searchBox")) return;
        load(current, true);
    }, AUTO_REFRESH_MS);

    // Coming back to the page (another app, another tab): show the latest at once.
    document.addEventListener("visibilitychange", function () {
        if (!signedIn || document.visibilityState !== "visible") return;
        idleCheck(); // a phone that slept longer than 15 minutes signs out now
        if (!signedIn) return;
        syncMe(); // also signs out at once an account that was removed meanwhile
        if (current === "stock" && stockCanRefresh()) load("stock", true);
    });

    /* ---------- One booking ---------- */

    var STATUS_BADGE = {
        pending: { text: "Waiting to confirm", className: "badge badge-dashed" },
        confirmed: { text: "Confirmed", className: "badge badge-solid" },
        cancelled: { text: "Cancelled", className: "badge badge-muted" }
    };

    var PAYMENT_BADGE = {
        pending: { text: "Not paid yet", className: "badge" },
        paid: { text: "Paid", className: "badge badge-solid" },
        failed: { text: "Payment failed", className: "badge badge-dashed" }
    };

    function badge(map, value) {
        var info = map[value] || { text: value, className: "badge" };
        return el("span", { className: info.className, text: info.text });
    }

    function button(label, kind, onClick) {
        return el("button", { type: "button", className: "btn btn-small " + kind, text: label, onclick: onClick });
    }

    function bookingCard(booking, headingLevel) {
        var cancelled = booking.bookingStatus === "cancelled";
        var whatsapp = whatsappNumber(booking.guestPhone);

        var badges = el("div", { className: "badges" }, [
            badge(STATUS_BADGE, booking.bookingStatus),
            cancelled ? null : badge(PAYMENT_BADGE, booking.paymentStatus)
        ]);

        var main = el("div", { className: "booking-main" }, [
            el("div", { className: "booking-top" }, [
                el(headingLevel || "h3", { className: "booking-name", text: booking.guestName }),
                badges
            ]),
            el("div", { className: "booking-details" }, [
                el("p", { className: "booking-room", text: (booking.roomName || "Room") + " · " + plural(booking.guests, "guest", "guests") }),
                el("p", {
                    className: "booking-dates",
                    text: stayDay(booking.checkIn) + " → " + stayDay(booking.checkOut) + " · " + plural(booking.nights, "night", "nights")
                }),
                el("p", { className: "booking-meta", text: formatRwf(booking.totalPrice) + " · " + booking.paymentMethod }),
                el("p", {
                    className: "booking-ref",
                    text: booking.bookingReference + (booking.createdAt ? " · booked " + bookedAt(booking.createdAt) : "")
                })
            ])
        ]);

        var contact = el("div", { className: "booking-contact" }, [
            el("a", { className: "contact-link", href: telHref(booking.guestPhone), "aria-label": "Call " + booking.guestName }, [
                icon("phone"),
                el("span", { text: booking.guestPhone })
            ]),
            whatsapp ? el("a", {
                className: "contact-link",
                href: "https://wa.me/" + whatsapp,
                target: "_blank",
                rel: "noopener noreferrer",
                "aria-label": "WhatsApp " + booking.guestName
            }, [icon("whatsapp"), el("span", { text: "WhatsApp" })]) : null,
            el("a", { className: "contact-link", href: "mailto:" + booking.guestEmail, "aria-label": "Email " + booking.guestName }, [
                icon("mail"),
                el("span", { text: booking.guestEmail })
            ])
        ]);

        var actions = el("div", { className: "booking-actions" });

        var card = el("article", {
            className: "booking" + (cancelled ? " is-cancelled" : ""),
            "data-id": booking._id
        }, [main, contact, actions]);

        function setBusy(busy) {
            actions.querySelectorAll("button").forEach(function (b) {
                b.disabled = busy;
            });
        }

        async function change(changes, doneMessage) {
            setBusy(true);

            try {
                var data = await api("PATCH", "/admin/bookings/" + booking._id, changes);
                card.replaceWith(bookingCard(data.booking, headingLevel));
                toast(doneMessage);

                // Today's lists can show the same guest twice (arriving and staying).
                if (current === "today") load("today", true);
            } catch (error) {
                if (error.status !== 401) toast(error.message, true);
                renderActions();
            }
        }

        function askToCancel() {
            actions.textContent = "";

            var keep = button("Keep it", "btn-ghost", function () {
                renderActions();
                actions.querySelector("button").focus();
            });

            actions.appendChild(el("p", {
                className: "confirm-text",
                text: "Cancel " + booking.guestName + "'s booking? The room becomes free for these dates."
            }));
            actions.appendChild(button("Yes, cancel", "btn-primary", function () {
                change({ bookingStatus: "cancelled" }, "Booking cancelled. The room is free again.");
            }));
            actions.appendChild(keep);
            keep.focus();
        }

        function renderActions() {
            actions.textContent = "";

            // seeing a booking and changing it are separate permissions
            if (!can("bookings.manage")) return;

            if (cancelled) {
                actions.appendChild(button("Bring back", "btn-ghost", function () {
                    change({ bookingStatus: "pending" }, "Booking brought back. It is waiting for you to confirm.");
                }));
                return;
            }

            if (booking.bookingStatus === "pending") {
                actions.appendChild(button("Confirm", "btn-primary", function () {
                    change({ bookingStatus: "confirmed" }, "Booking confirmed.");
                }));
            }

            if (booking.paymentStatus === "paid") {
                actions.appendChild(button("Mark as not paid", "btn-ghost", function () {
                    change({ paymentStatus: "pending" }, "Marked as not paid.");
                }));
            } else {
                actions.appendChild(button("Mark as paid", "btn-ghost", function () {
                    openPaidForm({
                        title: booking.guestName + " paid",
                        kicker: booking.bookingReference,
                        amount: booking.totalPrice,
                        method: METHOD_OF_BOOKING[booking.paymentMethod] || "cash",
                        onSave: function (paid) {
                            return change({ paymentStatus: "paid", paidAmount: paid.amount, paidWith: paid.method, paidDay: paid.day }, "Marked as paid: " + formatRwf(paid.amount) + " recorded as money in.");
                        }
                    });
                }));
                if (can("debts.manage")) {
                    actions.appendChild(button("Add to debts", "btn-ghost", function () {
                        openDebtForm({ from: {
                            kind: "room", id: booking._id, ref: booking.bookingReference,
                            name: booking.guestName, phone: booking.guestPhone, amount: booking.totalPrice,
                            description: (booking.roomName || "Room") + ", " + stayDay(booking.checkIn) + " → " + stayDay(booking.checkOut)
                        } });
                    }));
                }
            }

            actions.appendChild(button("Cancel booking", "btn-ghost btn-danger", askToCancel));
        }

        renderActions();
        return card;
    }

    function renderBookings(container, bookings, emptyText, headingLevel) {
        container.textContent = "";

        if (!bookings.length) {
            container.appendChild(el("p", { className: "empty", text: emptyText }));
            return;
        }

        bookings.forEach(function (booking) {
            container.appendChild(bookingCard(booking, headingLevel));
        });
    }

    /* ---------- Today ---------- */

    function stat(number, label, note, onClick, dark) {
        return el("button", { type: "button", className: "stat" + (dark ? " is-dark" : ""), onclick: onClick }, [
            el("span", { className: "stat-number", text: String(number) }),
            el("span", { className: "stat-label", text: label }),
            note ? el("span", { className: "stat-note", text: note }) : null
        ]);
    }

    function scrollToTitle(id) {
        return function () {
            $(id).scrollIntoView({ behavior: "smooth", block: "start" });
        };
    }

    function guestCount(list) {
        return list.reduce(function (sum, booking) {
            return sum + (Number(booking.guests) || 0);
        }, 0);
    }

    // today's confirmed event (one per day) on the Today page
    function renderEventsToday(list) {
        var box = $("eventsTodayList");
        box.textContent = "";
        $("eventsTodayBox").hidden = !list.length;

        list.forEach(function (event) {
            box.appendChild(el("article", { className: "booking event-today" }, [
                el("div", { className: "booking-main" }, [
                    el("div", { className: "booking-top" }, [
                        el("h3", { className: "booking-name", text: event.typeName + ", " + event.startTime + "–" + event.endTime }),
                        el("div", { className: "badges" }, [badge(PAYMENT_BADGE, event.paid ? "paid" : "pending")])
                    ]),
                    el("div", { className: "booking-details" }, [
                        el("p", { className: "booking-room", text: event.name + (event.organisation ? " · " + event.organisation : "") + " · " + plural(event.people, "person", "people") }),
                        el("p", { className: "booking-ref", text: event.ref })
                    ])
                ]),
                el("div", { className: "booking-contact" }, [
                    el("a", { className: "contact-link", href: telHref(event.phone), "aria-label": "Call " + event.name }, [icon("phone"), el("span", { text: event.phone })]),
                    el("a", { className: "contact-link", href: "#events", onclick: function (e) { e.preventDefault(); goToEvents("upcoming"); } }, [el("span", { text: "See in Events" })])
                ])
            ]));
        });
    }

    async function loadToday(quiet) {
        if (!quiet) {
            $("todayStats").textContent = "";
            placeholder($("roomsTonight"), "Loading…");
            ["arrivalsList", "departuresList", "stayingList"].forEach(function (id) {
                $(id).textContent = "";
            });
        }

        var data = await api("GET", "/admin/summary");

        $("todayDate").textContent = formatDay(data.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

        var stats = $("todayStats");
        stats.textContent = "";
        stats.appendChild(stat(data.arrivals.length, "Arriving today", plural(guestCount(data.arrivals), "guest", "guests"), scrollToTitle("arrivalsTitle")));
        stats.appendChild(stat(data.departures.length, "Leaving today", plural(guestCount(data.departures), "guest", "guests"), scrollToTitle("departuresTitle")));
        stats.appendChild(stat(data.staying.length, "Rooms taken tonight", plural(guestCount(data.staying), "guest", "guests"), scrollToTitle("stayingTitle")));
        stats.appendChild(stat(data.waitingForConfirmation, "Waiting to confirm", "Tap to see them", function () {
            state.status = "pending";
            state.when = "upcoming";
            state.q = "";
            syncBookingControls();
            window.location.hash = "#bookings";
        }, data.waitingForConfirmation > 0));
        stats.appendChild(stat(data.eventsWaiting || 0, "Event requests", "House parties and competitions", function () {
            goToEvents("waiting");
        }, data.eventsWaiting > 0));

        renderEventsToday(data.eventsToday || []);

        var tonight = $("roomsTonight");
        tonight.textContent = "";

        data.roomsTonight.forEach(function (room) {
            var pill;

            if (!room.open) pill = el("span", { className: "pill pill-closed", text: "Closed" });
            else if (room.free < 0) pill = el("span", { className: "pill pill-full", text: "Overbooked" });
            else if (room.free === 0) pill = el("span", { className: "pill pill-full", text: "Full" });
            else pill = el("span", { className: "pill", text: room.free + " free" });

            tonight.appendChild(el("div", { className: "tonight-room" }, [
                el("div", {}, [
                    el("p", { className: "tonight-name", text: room.name }),
                    el("p", { className: "tonight-count", text: room.booked + " of " + plural(room.totalRooms, "room", "rooms") + " booked" })
                ]),
                pill
            ]));
        });

        renderBookings($("arrivalsList"), data.arrivals, "No one is arriving today.");
        renderBookings($("departuresList"), data.departures, "No one is leaving today.");
        renderBookings($("stayingList"), data.staying, "No one is staying tonight.");
    }

    /* ---------- Bookings ---------- */

    function syncBookingControls() {
        document.querySelectorAll("#view-bookings .segmented button").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.getAttribute("data-when") === state.when));
        });
        $("statusFilter").value = state.status;
        $("searchBox").value = state.q;
    }

    document.querySelectorAll("#view-bookings .segmented button").forEach(function (b) {
        b.addEventListener("click", function () {
            state.when = b.getAttribute("data-when");
            syncBookingControls();
            load("bookings", false);
        });
    });

    $("statusFilter").addEventListener("change", function () {
        state.status = this.value;
        load("bookings", false);
    });

    $("searchBox").addEventListener("input", function () {
        var value = this.value.trim();
        clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
            if (value === state.q) return;
            state.q = value;
            load("bookings", false);
        }, 300);
    });

    async function loadBookings(quiet) {
        var request = ++bookingRequest;
        var list = $("bookingList");

        if (!quiet) {
            $("bookingCount").textContent = "";
            placeholder(list, "Loading bookings…");
        }

        var params = new URLSearchParams({ when: state.when, status: state.status });
        if (state.q) params.set("q", state.q);

        var data = await api("GET", "/admin/bookings?" + params.toString());

        if (request !== bookingRequest) return; // a newer search is on its way

        var words = { upcoming: "upcoming ", past: "past ", all: "" }[state.when];
        var countText = plural(data.count, words + "booking", words + "bookings");
        if (data.count >= 300) countText += " (showing the first 300)";
        $("bookingCount").textContent = countText;

        var empty = state.q
            ? "No bookings match “" + state.q + "”."
            : "No " + words + "bookings here yet.";

        renderBookings(list, data.bookings, empty, "h2");
    }

    /* ---------- Events: house parties and swimming competitions ---------- */

    var EVENT_STATUS = {
        waiting: { text: "Waiting to confirm", className: "badge badge-dashed" },
        confirmed: { text: "Confirmed", className: "badge badge-solid" },
        declined: { text: "Turned down", className: "badge badge-muted" },
        cancelled: { text: "Cancelled", className: "badge badge-muted" }
    };

    var EVENT_TYPES = [
        { key: "house-party", name: "House party" },
        { key: "swimming-competition", name: "Swimming competition" }
    ];

    var USUAL_EVENT_TIMES = { "house-party": ["14:00", "20:00"], "swimming-competition": ["08:00", "17:00"] };

    var events = { show: "waiting", types: [], request: 0 };

    // 06:00, 06:30 ... 23:30, the same as the website
    function eventTimes() {
        var times = [];
        for (var hour = 6; hour <= 23; hour += 1) {
            var h = (hour < 10 ? "0" : "") + hour;
            times.push(h + ":00", h + ":30");
        }
        return times;
    }

    function eventDay(text) {
        var opts = { weekday: "long", day: "numeric", month: "long" };
        if (text.slice(0, 4) !== kigaliToday().slice(0, 4)) opts.year = "numeric";
        return formatDay(text, opts);
    }

    function eventPriceText(price) {
        return price ? formatRwf(price) : "Price not set yet";
    }

    function eventCard(event, headingLevel) {
        var closed = event.status === "declined" || event.status === "cancelled";
        var whatsapp = whatsappNumber(event.phone);

        var badges = el("div", { className: "badges" }, [
            badge(EVENT_STATUS, event.status),
            event.status === "confirmed" ? badge(PAYMENT_BADGE, event.paid ? "paid" : "pending") : null
        ]);

        var where = event.source === "website"
            ? "asked on the website " + bookedAt(event.createdAt)
            : "added by " + (event.createdByName || "staff") + (event.source === "phone" ? " (phone)" : " (walk-in)") + " " + bookedAt(event.createdAt);

        var handled = "";
        if (event.status === "confirmed" && event.handledByName) handled = "Confirmed by " + event.handledByName;
        if (event.status === "declined") handled = "Turned down by " + event.handledByName + (event.reason ? ": " + event.reason : "");
        if (event.status === "cancelled") handled = "Cancelled by " + event.handledByName + (event.reason ? ": " + event.reason : "");

        var main = el("div", { className: "booking-main" }, [
            el("div", { className: "booking-top" }, [
                el(headingLevel || "h3", { className: "booking-name", text: event.name }),
                badges
            ]),
            el("div", { className: "booking-details" }, [
                el("p", { className: "booking-room event-type", text: event.typeName + " · " + plural(event.people, "person", "people") }),
                el("p", { className: "booking-dates", text: eventDay(event.day) + " · " + event.startTime + "–" + event.endTime }),
                event.organisation ? el("p", { className: "booking-meta", text: event.organisation }) : null,
                el("p", { className: "booking-meta", text: eventPriceText(event.price) }),
                event.note ? el("p", { className: "event-note", text: "“" + event.note + "”" }) : null,
                el("p", { className: "booking-ref", text: event.ref + " · " + where }),
                handled ? el("p", { className: "booking-ref", text: handled }) : null,
                event.dayTaken ? el("p", { className: "event-clash", text: "Another event is already confirmed on this day. Turn this down, or agree another day with them." }) : null
            ])
        ]);

        var contact = el("div", { className: "booking-contact" }, [
            el("a", { className: "contact-link", href: telHref(event.phone), "aria-label": "Call " + event.name }, [
                icon("phone"),
                el("span", { text: event.phone })
            ]),
            whatsapp ? el("a", {
                className: "contact-link",
                href: "https://wa.me/" + whatsapp,
                target: "_blank",
                rel: "noopener noreferrer",
                "aria-label": "WhatsApp " + event.name
            }, [icon("whatsapp"), el("span", { text: "WhatsApp" })]) : null,
            event.email ? el("a", { className: "contact-link", href: "mailto:" + event.email, "aria-label": "Email " + event.name }, [
                icon("mail"),
                el("span", { text: event.email })
            ]) : null
        ]);

        var actions = el("div", { className: "booking-actions" });

        var card = el("article", {
            className: "booking event-card-admin" + (closed ? " is-cancelled" : ""),
            "data-key": "event-" + event._id
        }, [main, contact, actions]);

        async function send(what, body, doneMessage) {
            actions.querySelectorAll("button, input").forEach(function (b) {
                b.disabled = true;
            });

            try {
                await api("POST", "/admin/events/" + event._id + "/" + what, body || {});
                toast(doneMessage);
                await load(current, true);
            } catch (error) {
                if (error.status !== 401) toast(error.message, true);
                if (error.status === 409) load(current, true);
                else renderActions();
            }
        }

        function askReason(kind) {
            actions.textContent = "";
            var id = kind + "-" + event._id;
            var input = el("input", {
                id: id,
                type: "text",
                maxlength: "200",
                autocomplete: "off",
                placeholder: kind === "decline" ? "For example: the day is already booked" : "For example: they changed their plans"
            });
            var form = el("form", { className: "staff-reset", novalidate: true }, [
                el("p", {
                    className: "confirm-text",
                    text: kind === "decline"
                        ? "Turn down " + event.name + "'s " + event.typeName.toLowerCase() + "? Call them to tell them."
                        : "Cancel " + event.name + "'s " + event.typeName.toLowerCase() + " on " + eventDay(event.day) + "? The day becomes free again."
                }),
                el("div", { className: "room-field" }, [el("label", { for: id, text: "Why? (optional, kept in the record)" }), input]),
                el("button", { type: "submit", className: "btn btn-primary btn-small", text: kind === "decline" ? "Turn down" : "Yes, cancel" }),
                button("Keep it", "btn-ghost", function () {
                    renderActions();
                    var first = actions.querySelector("button");
                    if (first) first.focus();
                })
            ]);
            form.addEventListener("submit", function (e) {
                e.preventDefault();
                if (kind === "decline") send("decline", { reason: input.value.trim() }, event.ref + " turned down.");
                else send("cancel", { reason: input.value.trim() }, event.ref + " cancelled. " + eventDay(event.day) + " is free again.");
            });
            actions.appendChild(form);
            input.focus();
        }

        function renderActions() {
            actions.textContent = "";
            if (!can("bookings.manage")) return;

            if (event.status === "waiting") {
                var confirm = button("Confirm", "btn-primary", function () {
                    send("confirm", null, event.ref + " confirmed. " + eventDay(event.day) + " is now booked.");
                });
                if (event.dayTaken) {
                    confirm.disabled = true;
                    confirm.setAttribute("title", "Another event is confirmed on this day");
                }
                actions.appendChild(confirm);
                actions.appendChild(button("Turn down", "btn-ghost", function () { askReason("decline"); }));
            }

            if (event.status === "confirmed") {
                if (event.paid) {
                    actions.appendChild(button("Mark as not paid", "btn-ghost", function () {
                        send("paid", { paid: false }, event.ref + " marked as not paid.");
                    }));
                } else {
                    actions.appendChild(button("Mark as paid", "btn-ghost", function () {
                        openPaidForm({
                            title: event.name + " paid",
                            kicker: event.ref + " · " + event.typeName,
                            amount: event.price,
                            method: "cash",
                            onSave: function (paid) {
                                return send("paid", { paid: true, paidAmount: paid.amount, paidWith: paid.method, paidDay: paid.day }, event.ref + " marked as paid: " + formatRwf(paid.amount) + " recorded as money in.");
                            }
                        });
                    }));
                    if (can("debts.manage")) {
                        actions.appendChild(button("Add to debts", "btn-ghost", function () {
                            openDebtForm({ from: {
                                kind: "event", id: event._id, ref: event.ref,
                                name: event.name, phone: event.phone, amount: event.price,
                                description: event.typeName + ", " + eventDay(event.day)
                            } });
                        }));
                    }
                }
                actions.appendChild(button("Cancel event", "btn-ghost btn-danger", function () { askReason("cancel"); }));
            }
        }

        renderActions();
        return card;
    }

    function setEventCount(show, count) {
        var badgeNode = document.querySelector('#eventShow [data-show="' + show + '"] .seg-count');
        if (!badgeNode) return;
        badgeNode.textContent = count ? String(count) : "";
        badgeNode.hidden = !count;
    }

    function syncEventControls() {
        document.querySelectorAll("#eventShow button").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.getAttribute("data-show") === events.show));
        });
    }

    document.querySelectorAll("#eventShow button").forEach(function (b) {
        b.addEventListener("click", function () {
            events.show = b.getAttribute("data-show");
            syncEventControls();
            load("events", false);
        });
    });

    function renderEventPrices() {
        var box = $("eventPrices");
        box.textContent = "";
        events.types.forEach(function (type, index) {
            if (index) box.appendChild(document.createTextNode(" · "));
            box.appendChild(el("strong", { text: type.name }));
            box.appendChild(document.createTextNode(" " + eventPriceText(type.price) + (type.open ? "" : " (website requests off)")));
        });
    }

    async function loadEvents(quiet) {
        var request = ++events.request;
        var list = $("eventList");

        if (!quiet) {
            $("eventCount").textContent = "";
            placeholder(list, "Loading events…");
        }

        var data = await api("GET", "/admin/events?show=" + events.show);
        if (request !== events.request) return; // a newer list is on its way

        events.types = data.types;
        renderEventPrices();
        setEventCount("waiting", data.counts.waiting);
        setEventCount("upcoming", data.counts.upcoming);

        var n = data.events.length;
        $("eventCount").textContent = {
            waiting: plural(n, "request waiting", "requests waiting") + (n ? ": confirm or turn them down after calling them" : ""),
            upcoming: plural(n, "event coming up", "events coming up"),
            past: plural(n, "past, turned down or cancelled event", "past, turned down or cancelled events")
        }[events.show];

        list.textContent = "";
        if (!n) {
            list.appendChild(el("p", {
                className: "empty",
                text: {
                    waiting: "No requests waiting. New ones from the website appear here.",
                    upcoming: "No events coming up yet.",
                    past: "Nothing here yet."
                }[events.show]
            }));
            return;
        }

        data.events.forEach(function (event) {
            list.appendChild(eventCard(event, "h2"));
        });
    }

    function goToEvents(show) {
        events.show = show;
        syncEventControls();
        if (current === "events") load("events", false);
        else window.location.hash = "#events";
    }

    /* A phone or walk-in booking, confirmed at once (big form) */
    function openEventForm() {
        var times = eventTimes();

        var type = choiceChips("Which event?", EVENT_TYPES.map(function (t) {
            return { value: t.key, label: t.name };
        }), "");
        var source = choiceChips("How did they book?", [
            { value: "phone", label: "By phone" },
            { value: "walk-in", label: "At the inn" }
        ], "phone");

        var day = el("input", { id: "eventFormDay", type: "date", min: kigaliToday(), max: addDays(kigaliToday(), 365) });
        var dayNote = el("p", { className: "help", id: "eventFormDay-note", "aria-live": "polite" });

        function timeSelect(id, chosen) {
            var select = el("select", { id: id });
            times.forEach(function (time) {
                select.appendChild(el("option", { value: time, text: time }));
            });
            select.value = chosen;
            return select;
        }

        var start = timeSelect("eventFormStart", "14:00");
        var end = timeSelect("eventFormEnd", "20:00");
        var timesTouched = false;
        [start, end].forEach(function (select) {
            select.addEventListener("change", function () { timesTouched = true; });
        });
        type.onChange(function () {
            var usual = USUAL_EVENT_TIMES[type.value()];
            if (usual && !timesTouched) {
                start.value = usual[0];
                end.value = usual[1];
            }
        });

        var people = bigNumber("eventFormPeople", { unit: "people", min: 1 });
        var name = el("input", { id: "eventFormName", type: "text", maxlength: "100", autocomplete: "off" });
        var phone = el("input", { id: "eventFormPhone", type: "tel", maxlength: "30", autocomplete: "off", placeholder: "078X XXX XXX" });
        var email = el("input", { id: "eventFormEmail", type: "text", inputmode: "email", maxlength: "254", autocomplete: "off" });
        var organisation = el("input", { id: "eventFormOrg", type: "text", maxlength: "100", autocomplete: "off", placeholder: "School, club or company" });
        var note = el("input", { id: "eventFormNote", type: "text", maxlength: "500", autocomplete: "off", placeholder: "For example: birthday, 60 swimmers" });

        // say at once when the day is already taken
        var taken = [];
        api("GET", "/events").then(function (data) {
            taken = data.takenDays || [];
            showDay();
        }).catch(function () { /* the server checks again when saving */ });

        function showDay() {
            dayNote.textContent = day.value && taken.indexOf(day.value) >= 0
                ? eventDay(day.value) + " already has an event. One event per day."
                : "";
        }
        day.addEventListener("change", showDay);

        openSheet({
            kicker: "Add event booking",
            title: "Phone or walk-in booking",
            sub: "Saved as confirmed: the day is taken at once. One event per day.",
            wide: true,
            fields: [
                type.node,
                el("div", { className: "sheet-pair" }, [
                    el("div", { className: "sheet-field" }, [el("label", { for: "eventFormDay", text: "Day" }), day, dayNote]),
                    el("div", { className: "sheet-pair" }, [
                        sheetField("eventFormStart", "From", [start]),
                        sheetField("eventFormEnd", "Until", [end])
                    ])
                ]),
                sheetField("eventFormPeople", "How many people?", [people.node]),
                el("div", { className: "sheet-pair" }, [
                    sheetField("eventFormName", "Name of the person booking", [name]),
                    sheetField("eventFormPhone", "Their phone number", [phone])
                ]),
                el("div", { className: "sheet-pair" }, [
                    sheetField("eventFormEmail", "Email (optional)", [email]),
                    sheetField("eventFormOrg", "School, club or company (optional)", [organisation])
                ]),
                sheetField("eventFormNote", "Note (optional)", [note]),
                source.node
            ],
            submitText: "Save booking",
            onSubmit: async function (ctx) {
                if (!type.value()) return ctx.problem("Choose the event.", { focus: type.focus });
                if (!day.value) return ctx.problem("Choose the day.", day);
                if (taken.indexOf(day.value) >= 0) return ctx.problem(eventDay(day.value) + " already has an event. One event per day.", day);
                if (end.value <= start.value) return ctx.problem("The end time must be after the start time.", end);
                var count = people.value();
                if (!Number.isInteger(count) || count < 1 || count > 1000) return ctx.problem("Enter how many people will come (1 to 1000).", people.input);
                if (!name.value.trim()) return ctx.problem("Enter the name of the person booking.", name);
                if ((phone.value.match(/\d/g) || []).length < 9) return ctx.problem("Enter their phone number (at least 9 digits).", phone);
                if (email.value.trim() && !EMAIL_PATTERN.test(email.value.trim())) return ctx.problem("Check the email address, or leave it empty.", email);
                if (!source.value()) return ctx.problem("Choose how they booked.", { focus: source.focus });

                try {
                    var data = await api("POST", "/admin/events", {
                        type: type.value(),
                        day: day.value,
                        startTime: start.value,
                        endTime: end.value,
                        people: count,
                        name: name.value.trim(),
                        phone: phone.value.trim(),
                        email: email.value.trim(),
                        organisation: organisation.value.trim(),
                        note: note.value.trim(),
                        source: source.value()
                    });
                    toast(data.event.ref + " saved. " + eventDay(data.event.day) + " is booked for " + data.event.name + ".");
                } catch (error) {
                    if (error.status === 409) {
                        if (taken.indexOf(day.value) < 0) taken.push(day.value);
                        showDay();
                        return ctx.problem(error.message, day);
                    }
                    throw error;
                }

                events.show = "upcoming";
                syncEventControls();
                await load("events", true);
            }
        });
    }

    /* The owner sets each event's price and whether the website takes requests */
    function openEventPrices() {
        var rows = events.types.map(function (type) {
            var id = "eventPrice-" + type.key;
            var price = el("input", { id: id, type: "text", inputmode: "numeric", autocomplete: "off", value: type.price ? String(type.price) : "" });
            var open = el("input", { type: "checkbox", id: id + "-open" });
            open.checked = type.open;
            return {
                type: type,
                price: price,
                open: open,
                node: el("div", { className: "event-price-row" }, [
                    el("p", { className: "event-price-name", text: type.name }),
                    sheetField(id, "Price for the event", [
                        el("div", { className: "input-with-unit" }, [price, el("span", { className: "input-unit", text: "RWF" })])
                    ], "Shown on the website. Leave empty to say \"Ask us for the price\"."),
                    el("label", { className: "switch", for: id + "-open" }, [
                        open,
                        el("span", { className: "switch-track", "aria-hidden": "true" }),
                        el("span", { text: "Take requests on the website" })
                    ])
                ])
            };
        });

        openSheet({
            kicker: "Events",
            title: "Prices",
            sub: "One fixed price for each kind of event. A new price applies to new bookings.",
            fields: rows.map(function (row) { return row.node; }),
            submitText: "Save prices",
            onSubmit: async function (ctx) {
                var changes = [];

                for (var i = 0; i < rows.length; i += 1) {
                    var row = rows[i];
                    var text = row.price.value.replace(/[\s,]/g, "");
                    var price = text === "" ? null : Number(text);
                    if (price !== null && (!Number.isInteger(price) || price < 1)) {
                        return ctx.problem("Enter the " + row.type.name.toLowerCase() + " price as a whole number of RWF, or leave it empty.", row.price);
                    }
                    var body = {};
                    if (price !== row.type.price) body.price = price;
                    if (row.open.checked !== row.type.open) body.open = row.open.checked;
                    if (Object.keys(body).length) changes.push({ key: row.type.key, body: body });
                }

                for (var j = 0; j < changes.length; j += 1) {
                    await api("PATCH", "/admin/events/types/" + changes[j].key, changes[j].body);
                }

                toast(changes.length ? "Prices saved. The website shows them now." : "Nothing changed.");
                await load("events", true);
            }
        });
    }

    $("addEventButton").addEventListener("click", openEventForm);
    $("eventPricesButton").addEventListener("click", openEventPrices);

    /* ---------- Availability grid ---------- */

    $("gridPrev").addEventListener("click", function () {
        state.gridFrom = addDays(state.gridFrom || kigaliToday(), -state.gridDays);
        state.selected = null;
        load("availability", false);
    });

    $("gridNext").addEventListener("click", function () {
        state.gridFrom = addDays(state.gridFrom || kigaliToday(), state.gridDays);
        state.selected = null;
        load("availability", false);
    });

    $("gridToday").addEventListener("click", function () {
        state.gridFrom = kigaliToday();
        state.selected = null;
        load("availability", false);
    });

    function cellInfo(room, night) {
        if (!room.open) return { text: night.booked ? night.booked + " booked" : "Closed", className: "cell is-closed", state: "closed to guests" };
        if (night.free < 0) return { text: "Over " + -night.free, className: "cell is-full is-over", state: "overbooked by " + -night.free };
        if (night.free === 0) return { text: "Full", className: "cell is-full", state: "full" };
        if (night.booked === 0) return { text: "Free", className: "cell", state: "free" };
        return { text: night.free + " left", className: "cell is-some", state: night.free + " free" };
    }

    async function loadAvailability(quiet) {
        if (!state.gridFrom) state.gridFrom = kigaliToday();

        var table = $("occTable");

        if (!quiet) {
            table.textContent = "";
            $("gridRange").textContent = "Loading…";
        }

        var data = await api("GET", "/admin/occupancy?from=" + state.gridFrom + "&days=" + state.gridDays);
        var today = kigaliToday();
        state.occupancy = data;

        var last = data.dates[data.dates.length - 1];
        $("gridRange").textContent = formatDay(data.from, { day: "numeric", month: "short" }) + " – " +
            formatDay(last, { day: "numeric", month: "short", year: "numeric" });

        table.textContent = "";
        table.appendChild(el("caption", { className: "visually-hidden", text: "Rooms booked each night" }));

        var headRow = el("tr", {}, [el("th", { scope: "col", className: "room-col", text: "Room" })]);

        data.dates.forEach(function (day, index) {
            var showMonth = index === 0 || day.slice(8) === "01";
            headRow.appendChild(el("th", { scope: "col", className: day === today ? "is-today" : null }, [
                el("span", { className: "day-head" }, [
                    el("span", { className: "day-wd", text: formatDay(day, { weekday: "short" }) }),
                    el("span", { className: "day-num", text: String(Number(day.slice(8))) }),
                    el("span", { className: "day-month", text: showMonth ? formatDay(day, { month: "short" }) : " " })
                ])
            ]));
        });

        table.appendChild(el("thead", {}, [headRow]));

        var body = el("tbody");

        data.rooms.forEach(function (room) {
            var row = el("tr", {}, [
                el("th", { scope: "row", className: "room-col" }, [
                    el("span", { className: "room-col-name", text: room.name }),
                    el("span", { className: "room-col-count", text: plural(room.totalRooms, "room", "rooms") + (room.open ? "" : " · closed") })
                ])
            ]);

            room.nights.forEach(function (night) {
                var info = cellInfo(room, night);
                var selected = state.selected && state.selected.roomId === String(room._id) && state.selected.date === night.date;

                var cell = el("button", {
                    type: "button",
                    className: info.className + (selected ? " is-selected" : ""),
                    "aria-label": room.name + ", " + formatDay(night.date, { weekday: "long", day: "numeric", month: "long" }) +
                        ": " + info.state + " (" + night.booked + " of " + room.totalRooms + " booked)",
                    "aria-pressed": String(Boolean(selected)),
                    onclick: function () {
                        state.selected = { roomId: String(room._id), date: night.date };
                        table.querySelectorAll(".cell.is-selected").forEach(function (c) {
                            c.classList.remove("is-selected");
                            c.setAttribute("aria-pressed", "false");
                        });
                        cell.classList.add("is-selected");
                        cell.setAttribute("aria-pressed", "true");
                        showNight(room, night, true);
                    }
                }, [info.text]);

                row.appendChild(el("td", {}, [cell]));
            });

            body.appendChild(row);
        });

        table.appendChild(body);

        // Keep the chosen night open after a refresh, otherwise show a hint.
        var detail = $("nightDetail");
        var picked = null;

        if (state.selected) {
            data.rooms.forEach(function (room) {
                if (String(room._id) !== state.selected.roomId) return;
                room.nights.forEach(function (night) {
                    if (night.date === state.selected.date) picked = { room: room, night: night };
                });
            });
        }

        if (picked) showNight(picked.room, picked.night, false);
        else {
            state.selected = null;
            placeholder(detail, "Tap a night in the grid to see who is staying.", "hint");
        }
    }

    function openBooking(reference) {
        state.q = reference;
        state.when = "all";
        state.status = "all";
        syncBookingControls();
        window.location.hash = "#bookings";
    }

    function showNight(room, night, scroll) {
        var detail = $("nightDetail");
        var free = Math.max(0, night.free);

        var summary = room.open
            ? night.booked + " of " + plural(room.totalRooms, "room", "rooms") + " booked · " + free + " free"
            : "Closed to guests · " + night.booked + " booked";

        var card = el("div", { className: "night-card" }, [
            el("h2", { text: room.name + " · " + formatDay(night.date, { weekday: "long", day: "numeric", month: "long" }) }),
            el("p", { className: "muted", text: summary })
        ]);

        if (night.guests.length) {
            var list = el("ul", { className: "night-guests" });

            night.guests.forEach(function (guest) {
                list.appendChild(el("li", { className: "night-guest" }, [
                    el("div", {}, [
                        el("p", { className: "night-guest-name", text: guest.guestName + " · " + plural(guest.guests, "guest", "guests") }),
                        el("p", {
                            className: "night-guest-meta",
                            text: stayDay(guest.checkIn) + " → " + stayDay(guest.checkOut) + " · " + guest.bookingReference +
                                " · " + (STATUS_BADGE[guest.bookingStatus] || { text: guest.bookingStatus }).text
                        })
                    ]),
                    button("Open booking", "btn-ghost", function () {
                        openBooking(guest.bookingReference);
                    })
                ]));
            });

            card.appendChild(list);
        } else {
            card.appendChild(el("p", { className: "hint", text: "No one has booked this room type for this night." }));
        }

        detail.textContent = "";
        detail.appendChild(card);

        if (scroll && window.innerWidth < 960) {
            detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
    }

    /* ---------- Rooms ---------- */

    function field(id, label, input, help, wide) {
        return el("div", { className: "room-field" + (wide ? " room-field-wide" : "") }, [
            el("label", { for: id, text: label }),
            input,
            help ? el("p", { className: "help", id: id + "-help", text: help }) : null
        ]);
    }

    function roomForm(room) {
        var id = String(room._id);

        var price = el("input", { id: "price-" + id, type: "number", inputmode: "numeric", min: "0", step: "1", required: true, value: String(room.pricePerNight), "aria-describedby": "price-" + id + "-help" });
        var total = el("input", { id: "total-" + id, type: "number", inputmode: "numeric", min: "1", max: "500", step: "1", required: true, value: String(room.totalRooms), "aria-describedby": "total-" + id + "-help" });
        var capacity = el("input", { id: "capacity-" + id, type: "number", inputmode: "numeric", min: "1", max: "20", step: "1", required: true, value: String(room.capacity) });
        var description = el("textarea", { id: "description-" + id, maxlength: "500", rows: "3" });
        description.value = room.description || "";

        var open = el("input", { type: "checkbox", id: "open-" + id });
        open.checked = room.available !== false;

        var message = el("p", { className: "room-form-message", role: "status" });
        var save = el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Save changes" });

        var form = el("form", { className: "room-form", novalidate: true }, [
            el("div", { className: "room-form-head" }, [
                el("h2", { text: room.name }),
                el("label", { className: "switch", for: "open-" + id }, [
                    open,
                    el("span", { className: "switch-track", "aria-hidden": "true" }),
                    el("span", { text: "Guests can book" })
                ])
            ]),
            el("div", { className: "room-fields" }, [
                field("price-" + id, "Price per night (RWF)", price, "Whole number, e.g. 25000"),
                field("total-" + id, "Number of rooms", total, "How many of these rooms the inn has"),
                field("capacity-" + id, "Guests per room", capacity, null),
                field("description-" + id, "Description", description, null, true)
            ]),
            el("div", { className: "room-form-foot" }, [save, message])
        ]);

        form.addEventListener("input", function () {
            message.textContent = "";
        });

        form.addEventListener("submit", async function (event) {
            event.preventDefault();

            var values = {
                pricePerNight: Number(price.value),
                totalRooms: Number(total.value),
                capacity: Number(capacity.value),
                available: open.checked,
                description: description.value.trim()
            };

            if (price.value === "" || !Number.isInteger(values.pricePerNight) || values.pricePerNight < 0) {
                message.textContent = "Please enter the price as a whole number of RWF.";
                price.focus();
                return;
            }

            if (!Number.isInteger(values.totalRooms) || values.totalRooms < 1 || values.totalRooms > 500) {
                message.textContent = "Number of rooms must be between 1 and 500.";
                total.focus();
                return;
            }

            if (!Number.isInteger(values.capacity) || values.capacity < 1 || values.capacity > 20) {
                message.textContent = "Guests per room must be between 1 and 20.";
                capacity.focus();
                return;
            }

            save.disabled = true;
            message.textContent = "Saving…";

            try {
                var data = await api("PATCH", "/admin/rooms/" + id, values);
                form.replaceWith(roomForm(data.room));
                toast(room.name + " saved.");
            } catch (error) {
                message.textContent = error.status === 401 ? "" : error.message;
                save.disabled = false;
            }
        });

        return form;
    }

    async function loadRooms(quiet) {
        var container = $("roomForms");

        if (!quiet) placeholder(container, "Loading rooms…");

        var data = await api("GET", "/admin/rooms");

        container.textContent = "";
        container.appendChild(el("p", {
            className: "room-note",
            text: "Guests can book a room type until every one of its rooms is taken for a night. Turning off “Guests can book” hides that room type from the website; bookings already made stay."
        }));

        data.rooms.forEach(function (room) {
            container.appendChild(roomForm(room));
        });
    }

    /* ---------- Users (owner and managers) ---------- */

    // what the signed-in person may give, from the server
    var people = { roles: ["staff"], departments: [] };

    function lastSignIn(iso) {
        return iso ? "Last signed in " + bookedAt(iso) : "Hasn't signed in yet";
    }

    function fillSelect(select, values, emptyLabel, chosen) {
        select.textContent = "";
        if (emptyLabel !== null) select.appendChild(el("option", { value: "", text: emptyLabel }));
        values.forEach(function (value) {
            select.appendChild(el("option", { value: value, text: value }));
        });
        select.value = chosen || "";
    }

    var ROLE_BADGE = {
        owner: "badge badge-solid",
        manager: "badge badge-dashed",
        staff: "badge"
    };

    var ROLE_SHORT = {
        owner: "Purchases, budgets, approvals, money reports, audit",
        manager: "Daily stock, supply requests, bookings",
        staff: "Asks for supplies"
    };

    function staffCard(account) {
        var isSelf = user && String(account._id) === String(user._id);
        var actions = el("div", { className: "booking-actions" });

        var card = el("article", { className: "staff-card" + (account.active ? "" : " is-off") }, [
            el("div", { className: "staff-body" }, [
                el("div", { className: "staff-top" }, [
                    el("h3", { className: "staff-name", text: account.name }),
                    el("div", { className: "badges" }, [
                        el("span", { className: ROLE_BADGE[account.role] || "badge", text: ROLE_NAMES[account.role] || account.role }),
                        account.active ? null : el("span", { className: "badge badge-muted", text: "Turned off" }),
                        account.twoStep && account.twoStep.on ? el("span", { className: "badge badge-dashed", text: "Two-step on" }) : null,
                        isSelf ? el("span", { className: "badge badge-dashed", text: "You" }) : null
                    ])
                ]),
                el("p", { className: "staff-email", text: account.email }),
                el("p", { className: "staff-role", text: ROLE_SHORT[account.role] + (account.department ? " · " + account.department : "") }),
                el("p", { className: "staff-meta", text: lastSignIn(account.lastLoginAt) })
            ]),
            actions
        ]);

        function setBusy(busy) {
            actions.querySelectorAll("button, input, select").forEach(function (b) {
                b.disabled = busy;
            });
        }

        async function change(method, body, doneMessage) {
            setBusy(true);

            try {
                var data = await api(method, "/admin/staff/" + account._id, body);
                if (method === "DELETE") card.remove();
                else card.replaceWith(staffCard(data.user));
                toast(doneMessage);
            } catch (error) {
                if (error.status !== 401) toast(error.message, true);
                renderActions();
            }
        }

        /* Role (owner only) and department */
        function editAccount() {
            actions.textContent = "";

            var form = el("form", { className: "staff-edit", novalidate: true });
            var fields = el("div", { className: "room-fields" });
            var roleSelect = null;

            if (people.roles.indexOf("manager") >= 0) {
                roleSelect = el("select", { id: "role-" + account._id });
                ["staff", "manager"].forEach(function (role) {
                    roleSelect.appendChild(el("option", { value: role, text: ROLE_NAMES[role] }));
                });
                roleSelect.value = account.role;
                fields.appendChild(el("div", { className: "room-field" }, [el("label", { for: "role-" + account._id, text: "Role" }), roleSelect]));
            }

            var dept = el("select", { id: "dept-" + account._id });
            fillSelect(dept, people.departments, "No department", account.department);
            fields.appendChild(el("div", { className: "room-field" }, [el("label", { for: "dept-" + account._id, text: "Department" }), dept]));

            form.appendChild(fields);
            form.appendChild(el("div", { className: "room-form-foot" }, [
                el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Save" }),
                button("Cancel", "btn-ghost", renderActions)
            ]));

            form.addEventListener("submit", function (event) {
                event.preventDefault();
                var body = { department: dept.value };
                if (roleSelect) body.role = roleSelect.value;
                change("PATCH", body, account.name + " saved.");
            });

            actions.appendChild(form);
            (roleSelect || dept).focus();
        }

        function askNewPassword() {
            actions.textContent = "";

            var id = "reset-" + account._id;
            var input = el("input", { id: id, type: "text", autocomplete: "new-password", spellcheck: "false", maxlength: "200" });
            var form = el("form", { className: "staff-reset", novalidate: true }, [
                el("div", { className: "room-field" }, [
                    el("label", { for: id, text: "New password for " + account.name }),
                    input
                ]),
                el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Save password" }),
                button("Cancel", "btn-ghost", renderActions)
            ]);

            form.addEventListener("submit", function (event) {
                event.preventDefault();
                if (input.value.length < 10) {
                    toast("The password must be at least 10 characters.", true);
                    input.focus();
                    return;
                }
                change("PATCH", { password: input.value }, "Password changed. Give " + account.name + " the new password.");
            });

            actions.appendChild(form);
            input.focus();
        }

        function askToRemove() {
            actions.textContent = "";

            var keep = button("Keep", "btn-ghost", renderActions);

            actions.appendChild(el("p", {
                className: "confirm-text",
                text: "Remove " + account.name + "? They will not be able to sign in any more."
            }));
            actions.appendChild(button("Yes, remove", "btn-primary", function () {
                change("DELETE", null, account.name + " has been removed and signed out.");
            }));
            actions.appendChild(keep);
            keep.focus();
        }

        function renderActions() {
            actions.textContent = "";

            if (!account.canEdit) {
                var why = "";
                if (isSelf) why = "This is you. Change your password in My account.";
                else if (account.fromEnv && isOwner()) why = "The owner's sign-in comes from the server (ADMIN_EMAIL and ADMIN_PASSWORD on Render). Change it there.";
                else if (account.role === "manager") why = "Only the owner can change a manager.";
                if (why) actions.appendChild(el("p", { className: "staff-meta", text: why }));
                else actions.hidden = true;
                return;
            }

            actions.appendChild(button(people.roles.indexOf("manager") >= 0 ? "Role & department" : "Department", "btn-ghost", editAccount));
            actions.appendChild(button("Reset password", "btn-ghost", askNewPassword));
            actions.appendChild(button(account.active ? "Turn off" : "Turn on", "btn-ghost", function () {
                change(
                    "PATCH",
                    { active: !account.active },
                    account.active ? account.name + " has been turned off and signed out." : account.name + " can sign in again."
                );
            }));
            if (account.twoStep && account.twoStep.on) {
                actions.appendChild(button("Turn off two-step", "btn-ghost", askTwoStepOff));
            }
            actions.appendChild(button("Remove", "btn-ghost btn-danger", askToRemove));
        }

        /* A lost phone: two-step sign-in off, so their password alone works
           until they set it up again in My account. */
        function askTwoStepOff() {
            actions.textContent = "";
            var keep = button("Keep it on", "btn-ghost", renderActions);
            actions.appendChild(el("p", {
                className: "confirm-text",
                text: "Turn off two-step sign-in for " + account.name + "? Do this only if they lost their phone. " +
                    "They will sign in with their password alone until they set it up again in My account."
            }));
            actions.appendChild(button("Yes, turn it off", "btn-primary", function () {
                change("PATCH", { twoStepOff: true }, "Two-step sign-in is off for " + account.name + ". They have been signed out.");
            }));
            actions.appendChild(keep);
            keep.focus();
        }

        renderActions();
        return card;
    }

    async function loadUsers(quiet) {
        var list = $("staffList");

        if (!quiet) placeholder(list, "Loading accounts…");

        var data = await api("GET", "/admin/staff");
        var canAddManagers = (data.roles || []).indexOf("manager") >= 0;

        people.roles = data.roles || ["staff"];
        people.departments = data.departments || [];

        $("usersIntro").textContent = canAddManagers
            ? "People who can sign in to this dashboard. Their role decides what they can do."
            : "Add staff so they can ask for supplies. Only the owner can add or change managers.";

        $("staffRoleField").hidden = !canAddManagers;
        if (!canAddManagers) $("staffRole").value = "staff";

        var dept = $("staffDept");
        if (dept.options.length <= 1) fillSelect(dept, people.departments, "No department", dept.value);

        list.textContent = "";
        data.staff.forEach(function (account) {
            list.appendChild(staffCard(account));
        });
    }

    $("addStaffForm").addEventListener("input", function () {
        $("addStaffMessage").textContent = "";
    });

    $("addStaffForm").addEventListener("submit", async function (event) {
        event.preventDefault();

        var form = this;
        var name = $("staffName");
        var email = $("staffEmail");
        var password = $("staffPassword");
        var message = $("addStaffMessage");
        var add = $("addStaffButton");

        if (!name.value.trim()) {
            message.textContent = "Please enter their name.";
            name.focus();
            return;
        }

        if (!EMAIL_PATTERN.test(email.value.trim())) {
            message.textContent = "Please enter a valid email address.";
            email.focus();
            return;
        }

        if (password.value.length < 10) {
            message.textContent = "The first password must be at least 10 characters.";
            password.focus();
            return;
        }

        var body = {
            name: name.value.trim(),
            email: email.value.trim(),
            password: password.value,
            role: $("staffRoleField").hidden ? "staff" : $("staffRole").value,
            department: $("staffDept").value
        };

        add.disabled = true;
        message.textContent = "Adding…";

        try {
            var data = await api("POST", "/admin/staff", body);
            form.reset();
            message.textContent = "";
            toast(data.user.name + " can now sign in with " + data.user.email + " as " + ROLE_NAMES[data.user.role].toLowerCase() + ".");
            load("users", true);
        } catch (error) {
            message.textContent = error.status === 401 ? "" : error.message;
        } finally {
            add.disabled = false;
        }
    });

    /* ---------- My account ---------- */

    async function loadAccount() {
        var data = await api("GET", "/admin/me");
        applyUser(data.user);

        $("myName").textContent = user.name;
        $("myEmail").textContent = user.email;
        $("myRole").textContent = (ROLE_NAMES[user.role] || user.role) + (user.department ? " · " + user.department : "");

        var list = $("myPerms");
        list.textContent = "";
        (ROLE_DUTIES[user.role] || []).forEach(function (duty) {
            list.appendChild(el("li", { text: duty }));
        });

        $("envOwnerNote").hidden = !user.fromEnv;
        $("weakPasswordNote").hidden = !user.passwordWeak;
        $("passwordForm").hidden = Boolean(user.fromEnv);
        renderTwoStep(data.backupCodesLeft || 0);
    }

    $("passwordForm").addEventListener("input", function () {
        $("passwordMessage").textContent = "";
    });

    $("passwordForm").addEventListener("submit", async function (event) {
        event.preventDefault();

        var form = this;
        var oldPassword = $("currentPassword");
        var newPassword = $("newPassword");
        var again = $("repeatPassword");
        var message = $("passwordMessage");
        var save = $("passwordButton");

        if (!oldPassword.value) {
            message.textContent = "Please enter your current password.";
            oldPassword.focus();
            return;
        }

        if (newPassword.value.length < 10) {
            message.textContent = "The new password must be at least 10 characters.";
            newPassword.focus();
            return;
        }

        if (newPassword.value !== again.value) {
            message.textContent = "The two new passwords are not the same.";
            again.focus();
            return;
        }

        save.disabled = true;
        message.textContent = "Saving…";

        try {
            var data = await api("POST", "/admin/me/password", {
                currentPassword: oldPassword.value,
                newPassword: newPassword.value
            });
            setToken(data.token);
            form.reset();
            message.textContent = "";
            toast("Password changed. Other phones and computers have been signed out.");
        } catch (error) {
            message.textContent = error.status === 401 ? "" : error.message;
        } finally {
            save.disabled = false;
        }
    });

    /* ---------- Stock ---------- */

    var stock = {
        tab: "",
        items: [],
        categories: [],
        departments: [],
        summary: null,
        counts: [],
        archived: false,
        q: "",
        category: "",
        only: "",          /* "", "low" or "out" */
        changed: {},       /* items whose remaining changed since the last refresh */
        updatedAt: null,
        changesBefore: "",
        reportFrom: "",
        reportTo: "",
        report: null,
        catalog: [],
        requests: [],
        purchases: [],
        budgetMonth: "",
        auditArea: "",
        auditQ: "",
        auditBefore: "",
        auditEntries: []
    };

    // the sections inside Stock, and what each needs
    var STOCK_TABS = ["items", "requests", "purchases", "budget", "changes", "report", "audit"];
    var STOCK_TAB_NEEDS = {
        items: "stock.view",
        requests: "requests.make|requests.manage",
        purchases: "purchases.view",
        budget: "budget.manage",
        changes: "stock.view",
        report: "stock.view",
        audit: "audit.view"
    };

    function qty(value) {
        return Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
    }

    function signed(value) {
        var number = Number(value || 0);
        return (number > 0 ? "+" : number < 0 ? "−" : "") + qty(Math.abs(number));
    }

    function signedRwf(value) {
        var number = Math.round(Number(value || 0));
        return (number > 0 ? "+" : number < 0 ? "−" : "") + formatRwf(Math.abs(number));
    }

    function monthName(month) {
        return new Date(month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    }

    function shortDay(text) {
        return formatDay(text, { day: "numeric", month: "short", year: "numeric" });
    }

    var STOCK_STATUS = {
        ok: { text: "Enough", className: "pill" },
        low: { text: "Running low", className: "pill pill-low" },
        out: { text: "Out of stock", className: "pill pill-full" }
    };

    function itemById(id) {
        for (var i = 0; i < stock.items.length; i += 1) {
            if (stock.items[i]._id === id) return stock.items[i];
        }
        return null;
    }

    function stockMatches(item) {
        if (stock.category && item.category !== stock.category) return false;
        if (stock.only === "low" && item.status !== "low") return false;
        if (stock.only === "out" && item.status !== "out") return false;
        if (stock.q && item.name.toLowerCase().indexOf(stock.q.toLowerCase()) < 0) return false;
        return true;
    }

    function stockTabAllowed(tab) {
        return Boolean(STOCK_TAB_NEEDS[tab]) && canAny(STOCK_TAB_NEEDS[tab]);
    }

    function defaultStockTab() {
        for (var i = 0; i < STOCK_TABS.length; i += 1) {
            if (stockTabAllowed(STOCK_TABS[i])) return STOCK_TABS[i];
        }
        return "requests";
    }

    function showStockTab(tab) {
        if (!stockTabAllowed(tab)) tab = defaultStockTab();
        stock.tab = tab;

        document.querySelectorAll("[data-stock-tab]").forEach(function (b) {
            var on = b.getAttribute("data-stock-tab") === tab;
            b.setAttribute("aria-pressed", String(on));
            // on a phone the row of sections scrolls: keep the chosen one in view
            if (on && b.parentNode.scrollWidth > b.parentNode.clientWidth) {
                b.parentNode.scrollLeft = Math.max(0, b.offsetLeft - 24);
            }
        });

        STOCK_TABS.forEach(function (name) {
            $("stock-" + name).hidden = name !== tab;
        });
    }

    function loadStockTab(tab, quiet) {
        if (tab === "items") {
            renderApprovals();
            renderStockList();
            return Promise.resolve();
        }
        if (tab === "requests") return loadRequests(quiet);
        if (tab === "purchases") return loadPurchases(quiet);
        if (tab === "budget") return loadBudget();
        if (tab === "changes") return loadChanges(false);
        if (tab === "report") return loadReport();
        return loadAudit(false);
    }

    // switching section also refreshes the numbers and badges
    document.querySelectorAll("[data-stock-tab]").forEach(function (b) {
        b.addEventListener("click", function () {
            showStockTab(b.getAttribute("data-stock-tab"));
            load("stock", false);
        });
    });

    /* A small number on a section button, e.g. Requests (3) */
    function setTabCount(tab, count) {
        var badge = document.querySelector('[data-stock-tab="' + tab + '"] .seg-count');
        if (!badge) return;
        badge.textContent = count ? String(count) : "";
        badge.hidden = !count;
    }

    function renderStockStats() {
        var box = $("stockStats");
        var s = stock.summary;
        box.textContent = "";

        box.appendChild(stat(s.items, "Items", "Tap to see all", function () {
            stock.only = "";
            stock.category = "";
            stock.q = "";
            $("stockSearch").value = "";
            $("stockCategory").value = "";
            showStockTab("items");
            renderStockList();
        }));
        box.appendChild(stat(s.low, "Running low", "Tap to see them", function () {
            stock.only = "low";
            showStockTab("items");
            renderStockList();
        }, s.low > 0));
        box.appendChild(stat(s.out, "Out of stock", "Tap to see them", function () {
            stock.only = "out";
            showStockTab("items");
            renderStockList();
        }, s.out > 0));

        if (s.value !== undefined) {
            box.appendChild(stat(formatRwf(s.value), "Value in store", "At the last price paid", function () {
                showStockTab("report");
                loadReport().catch(showLoadError);
            }));
        } else if (s.requestsWaiting !== undefined) {
            box.appendChild(stat(s.requestsWaiting, "Requests waiting", "Tap to see them", function () {
                showStockTab("requests");
                loadRequests(false).catch(showLoadError);
            }, s.requestsWaiting > 0));
        }

        setTabCount("requests", s.requestsWaiting || 0);
        setTabCount("purchases", s.purchasesWaiting || 0);
        setTabCount("items", can("stock.approve") ? s.countsWaiting : 0);
    }

    function renderStockAlert() {
        var box = $("stockAlert");
        var short = stock.items.filter(function (item) {
            return item.active && item.status !== "ok";
        });

        if (!short.length) {
            box.hidden = true;
            return;
        }

        var names = short.slice(0, 8).map(function (item) {
            return item.name + " (" + (item.status === "out" ? "none left" : qty(item.quantity) + " " + item.unit + " left") + ")";
        });

        box.textContent = "Buy soon: " + names.join(", ") + (short.length > 8 ? " and " + (short.length - 8) + " more." : ".");
        if (can("purchases.record")) {
            box.appendChild(el("span", { text: " " }));
            box.appendChild(button("Buy these", "btn-primary btn-small stock-alert-button", function () { addStock(short); }));
        }
        box.hidden = false;
    }

    /* How much to buy so an item is comfortably above its warning level again:
       twice the warning level, less what is there (rounded up). Empty when not low. */
    function suggestedAmount(item) {
        if (!(item.lowStockAt > 0)) return null;
        var need = item.lowStockAt * 2 - Math.max(item.quantity, 0);
        if (need <= 0) return null;
        return isWholeUnit(item.unit) ? Math.ceil(need - 1e-9) : Math.ceil(need * 10 - 1e-9) / 10;
    }

    /* "+ Add stock": new stock comes in through a purchase (what was bought, for how much,
       from where). The owner records it, already filled in; a manager checks in what the
       owner bought, under Purchases. */
    async function addStock(items) {
        if (can("purchases.record")) {
            openPurchaseForm(items.map(function (item) { return { item: item, quantity: suggestedAmount(item) }; }));
            return;
        }

        var item = items[0];
        try {
            var data = await api("GET", "/admin/purchases");
            var coming = (data.purchases || []).filter(function (p) {
                return p.status === "waiting" && p.lines.some(function (line) { return String(line.itemId) === String(item._id); });
            });
            showStockTab("purchases");
            await loadPurchases(false);
            toast(coming.length
                ? "The owner bought " + item.name + ": press Check in on " + coming[0].ref + " when it arrives, and the stock goes up."
                : "New " + item.name + " is added when the owner records a purchase. Ask the owner; you check it in here when it arrives.");
        } catch (error) {
            if (error.status !== 401) toast(error.message, true);
        }
    }

    function fillCategorySelect() {
        var select = $("stockCategory");
        if (select.options.length > 1) return;

        stock.categories.forEach(function (category) {
            select.appendChild(el("option", { value: category, text: category }));
        });
    }

    $("stockSearch").addEventListener("input", function () {
        stock.q = this.value.trim();
        renderStockList();
    });

    $("stockCategory").addEventListener("change", function () {
        stock.category = this.value;
        renderStockList();
    });

    $("showArchived").addEventListener("change", function () {
        stock.archived = this.checked;
        load("stock", false);
    });

    /* ----- Count differences waiting for the owner ----- */

    function renderApprovals() {
        var box = $("approvalsBox");
        box.textContent = "";

        if (!can("stock.approve") || !stock.counts.length) {
            box.hidden = true;
            return;
        }

        box.hidden = false;
        box.appendChild(el("h2", { className: "approvals-title", text: "Waiting for your approval" }));
        box.appendChild(el("p", {
            className: "stock-meta",
            text: "A manager counted these and found a different number. The stock only changes when you approve."
        }));

        stock.counts.forEach(function (count) {
            box.appendChild(approvalRow(count));
        });
    }

    function approvalRow(count) {
        var row = el("article", { className: "approval-row" });
        var actions = el("div", { className: "booking-actions" });

        function busy(on) {
            actions.querySelectorAll("button, input").forEach(function (b) {
                b.disabled = on;
            });
        }

        async function decide(path, body, done) {
            busy(true);
            try {
                await api("POST", "/admin/stock/counts/" + count._id + "/" + path, body);
                toast(done);
                load("stock", true);
            } catch (error) {
                if (error.status !== 401) toast(error.message, true);
                renderActions();
            }
        }

        function askReason() {
            actions.textContent = "";
            var id = "reason-" + count._id;
            var input = el("input", { id: id, type: "text", maxlength: "200", placeholder: "For example: please count again", autocomplete: "off" });
            var form = el("form", { className: "staff-reset", novalidate: true }, [
                el("div", { className: "room-field" }, [el("label", { for: id, text: "Why? (optional)" }), input]),
                el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Turn down" }),
                button("Cancel", "btn-ghost", renderActions)
            ]);
            form.addEventListener("submit", function (event) {
                event.preventDefault();
                decide("reject", { reason: input.value.trim() }, "Count turned down. The stock stays at " + qty(count.recorded) + " " + count.unit + ".");
            });
            actions.appendChild(form);
            input.focus();
        }

        function renderActions() {
            actions.textContent = "";
            actions.appendChild(button("Approve " + signed(count.change), "btn-primary", function () {
                decide("approve", null, count.itemName + " is now " + qty(count.counted) + " " + count.unit + ".");
            }));
            actions.appendChild(button("Turn down", "btn-ghost", askReason));
        }

        row.appendChild(el("div", {}, [
            el("p", { className: "approval-what" }, [
                el("strong", { text: count.itemName }),
                " · counted " + qty(count.counted) + " " + count.unit + ", record says " + qty(count.recorded)
            ]),
            el("p", {
                className: "stock-meta",
                text: "Difference " + signed(count.change) + " " + count.unit +
                    (count.value !== undefined ? " (" + signedRwf(count.value) + ")" : "") +
                    " · by " + count.countedByName + " · " + shortDay(count.day)
            }),
            count.note ? el("p", { className: "stock-notes", text: count.note }) : null
        ]));
        row.appendChild(actions);
        renderActions();
        return row;
    }

    /* ----- Items ----- */

    function renderStockList() {
        var list = $("stockList");
        var shown = stock.items.filter(stockMatches);
        var count = $("stockCount");

        list.textContent = "";
        count.textContent = "";

        if (stock.only) {
            count.appendChild(document.createTextNode(
                (stock.only === "low" ? "Showing items running low" : "Showing items that are out of stock") + " · "
            ));
            count.appendChild(el("button", {
                type: "button",
                className: "link-btn",
                text: "Show all",
                onclick: function () {
                    stock.only = "";
                    renderStockList();
                }
            }));
        } else if (stock.items.length) {
            count.textContent = plural(shown.length, "item", "items") + (stock.updatedAt ? " · updated " + clock(stock.updatedAt) : "");
        }

        if (!stock.items.length) {
            var empty = el("div", { className: "empty stock-empty" }, [
                el("p", { text: "Nothing is in the stock list yet." })
            ]);

            if (can("stock.items")) {
                empty.appendChild(el("p", { text: "Add your own items, or start with a list of common things an inn keeps (toilet paper, soap, towels, water…). You can change or archive any of them." }));
                empty.appendChild(button("Add common items", "btn-primary", async function () {
                    this.disabled = true;
                    try {
                        var data = await api("POST", "/admin/stock/items/starter");
                        toast(plural(data.added, "item", "items") + " added. They come into stock when a purchase is checked in.");
                        load("stock", true);
                    } catch (error) {
                        if (error.status !== 401) toast(error.message, true);
                        this.disabled = false;
                    }
                }));
            }

            list.appendChild(empty);
            return;
        }

        var unused = stock.items.filter(function (item) {
            return item.quantity === 0 && item.changes === 0;
        });

        if (can("stock.delete") && unused.length && !stock.only && !stock.q && !stock.category) {
            list.appendChild(unusedBar(unused.length));
        }

        if (!shown.length) {
            list.appendChild(el("p", { className: "empty", text: "No items match." }));
            return;
        }

        var lastCategory = "";

        shown.forEach(function (item) {
            if (item.category !== lastCategory) {
                lastCategory = item.category;
                list.appendChild(el("h2", { className: "stock-group", text: item.category }));
            }
            list.appendChild(stockCard(item));
        });

        stock.changed = {};
    }

    /* Clears items nobody has counted, used or received, e.g. the common items. */
    function unusedBar(count) {
        var bar = el("div", { className: "stock-unused" });

        function ask() {
            bar.textContent = "";
            bar.appendChild(el("p", {
                className: "confirm-text",
                text: "Delete the " + plural(count, "item", "items") + " that " + (count === 1 ? "has" : "have") +
                    " never been counted, used or received? You can add items again at any time."
            }));
            var keep = button("Cancel", "btn-ghost", show);
            bar.appendChild(button("Yes, delete them", "btn-primary", async function () {
                this.disabled = true;
                try {
                    var data = await api("POST", "/admin/stock/items/remove-unused");
                    toast(plural(data.removed, "unused item", "unused items") + " deleted.");
                    load("stock", true);
                } catch (error) {
                    if (error.status !== 401) toast(error.message, true);
                    show();
                }
            }));
            bar.appendChild(keep);
            keep.focus();
        }

        function show() {
            bar.textContent = "";
            bar.appendChild(el("p", {
                text: plural(count, "item has", "items have") + " never been counted, used or received."
            }));
            bar.appendChild(button("Delete unused items", "btn-ghost btn-danger", ask));
        }

        show();
        return bar;
    }

    function replaceItem(updated) {
        stock.items = stock.items.map(function (item) {
            return item._id === updated._id ? updated : item;
        });
    }

    async function refreshStockSummary() {
        try {
            var data = await api("GET", "/admin/stock/items" + (stock.archived ? "?archived=1" : ""));
            stock.items = data.items;
            stock.summary = data.summary;
            renderStockStats();
            renderStockAlert();

            // keep the "never counted, used or received" bar in step
            var bar = document.querySelector("#stockList .stock-unused");
            var unused = stock.items.filter(function (item) {
                return item.quantity === 0 && item.changes === 0;
            }).length;
            if (bar && unused) bar.replaceWith(unusedBar(unused));
            else if (bar) bar.remove();
        } catch (error) {
            /* the card already shows the change */
        }
    }

    function clock(date) {
        return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kigali" });
    }

    /* ---------- Debts: customers who owe the inn money ----------
       Totals at the top (still owed, late, paid back this month), then the debts:
       still owed (late ones first), late, paid, or forgiven / cancelled.
       The owner and the manager record debts and payments; only the owner forgives
       what is left or cancels a debt recorded by mistake. */

    var debts = { show: "open", q: "", request: 0, list: [] };

    var DEBT_KINDS = [
        { value: "room", label: "Room booking" },
        { value: "event", label: "Event" },
        { value: "restaurant", label: "Restaurant or bar" },
        { value: "other", label: "Other" }
    ];
    var DEBT_KIND_NAMES = { room: "Room booking", event: "Event", restaurant: "Restaurant or bar", other: "Other" };
    var PAY_METHODS = [
        { value: "cash", label: "Cash" },
        { value: "momo", label: "MTN MoMo" },
        { value: "airtel", label: "Airtel Money" },
        { value: "card", label: "Card" },
        { value: "bank", label: "Bank" }
    ];
    var PAY_METHOD_NAMES = { cash: "Cash", momo: "MTN MoMo", airtel: "Airtel Money", card: "Card", bank: "Bank" };
    var DEBT_BADGE = {
        open: { text: "Still owed", className: "badge" },
        late: { text: "Late", className: "badge badge-late" },
        paid: { text: "Paid", className: "badge badge-solid" },
        forgiven: { text: "Forgiven", className: "badge badge-muted" },
        cancelled: { text: "Cancelled", className: "badge badge-muted" }
    };

    function debtDay(text) { return formatDay(text, { day: "numeric", month: "short", year: "numeric" }); }

    function daysBetween(from, to) {
        return Math.round((new Date(to + "T00:00:00Z") - new Date(from + "T00:00:00Z")) / 86400000);
    }

    // a whole number of RWF from what was typed ("50,000" is fine); NaN if not
    function rwfTyped(value) {
        var clean = String(value || "").replace(/[\s,]/g, "").replace(/^rwf/i, "");
        return /^\d+$/.test(clean) ? Number(clean) : NaN;
    }

    function moneyInput(id, value) {
        return el("div", { className: "input-with-unit" }, [
            el("input", { id: id, type: "text", inputmode: "numeric", autocomplete: "off", value: value ? String(value) : "" }),
            el("span", { className: "input-unit", text: "RWF" })
        ]);
    }

    function debtStats(summary) {
        var box = $("debtStats");
        box.textContent = "";
        box.appendChild(moneyStat(summary.owed, "Still owed",
            summary.openCount ? plural(summary.customers, "customer", "customers") + " · " + plural(summary.openCount, "debt", "debts") : "Nobody owes the inn money"));
        var late = moneyStat(summary.overdueOwed, "Late",
            summary.overdueCount ? plural(summary.overdueCount, "debt", "debts") + " past the day they promised" : "Nothing late");
        if (summary.overdueCount) late.classList.add("is-alert");
        box.appendChild(late);
        box.appendChild(moneyStat(summary.paidThisMonth, "Paid back this month", plural(summary.paymentsThisMonth, "payment", "payments")));
    }

    function debtCard(debt, today) {
        var open = debt.status === "open";
        var whatsapp = debt.phone ? whatsappNumber(debt.phone) : "";
        var shown = open && debt.overdue ? "late" : debt.status;
        var paidShare = debt.amount ? Math.min(1, (debt.paid + debt.forgiven) / debt.amount) : 0;

        var when = "Since " + debtDay(debt.day);
        if (debt.dueDay) {
            when += " · pay by " + debtDay(debt.dueDay);
            if (debt.overdue) when += " (" + plural(daysBetween(debt.dueDay, today), "day", "days") + " late)";
        }

        var forWhat = DEBT_KIND_NAMES[debt.kind] + (debt.linkedRef ? " " + debt.linkedRef : "") + (debt.description ? ": " + debt.description : "");

        var bar = el("div", { className: "debt-bar", "aria-hidden": "true" }, [el("span")]);
        bar.firstChild.style.width = Math.round(paidShare * 100) + "%";

        var details = [
            el("p", { className: "debt-amount" }, open
                ? [el("strong", { text: formatRwf(debt.left) }), document.createTextNode(" left of " + formatRwf(debt.amount))]
                : [el("strong", { text: formatRwf(debt.amount) }), document.createTextNode(
                    debt.status === "paid" ? " paid in full" :
                    debt.status === "forgiven" ? " · paid " + formatRwf(debt.paid) + ", forgave " + formatRwf(debt.forgiven) :
                    " · cancelled")]),
            debt.status !== "cancelled" ? bar : null,
            el("p", { className: "booking-room", text: forWhat }),
            el("p", { className: "booking-dates", text: when }),
            el("p", { className: "booking-ref", text: debt.ref + " · recorded by " + (debt.createdByName || "someone") }),
            debt.note ? el("p", { className: "booking-meta", text: "Note: " + debt.note }) : null,
            debt.reason ? el("p", { className: "booking-meta", text: (debt.status === "forgiven" ? "Forgiven" : "Cancelled") + " by " + debt.closedByName + ": " + debt.reason }) : null
        ];

        if (debt.payments.length) {
            details.push(el("div", { className: "debt-payments" }, [
                el("p", { className: "debt-payments-title", text: plural(debt.payments.length, "payment", "payments") + ", " + formatRwf(debt.paid) }),
                el("ul", {}, debt.payments.slice().reverse().map(function (p) {
                    return el("li", {}, [
                        el("span", { className: "debt-pay-day", text: debtDay(p.day) }),
                        el("strong", { text: formatRwf(p.amount) }),
                        el("span", { text: PAY_METHOD_NAMES[p.method] + (p.receivedByName ? " · received by " + p.receivedByName : "") + (p.note ? " · " + p.note : "") })
                    ]);
                }))
            ]));
        }

        var main = el("div", { className: "booking-main" }, [
            el("div", { className: "booking-top" }, [
                el("h2", { className: "booking-name", text: debt.customerName }),
                el("div", { className: "badges" }, [badge(DEBT_BADGE, shown)])
            ]),
            el("div", { className: "booking-details" }, details)
        ]);

        var contact = debt.phone ? el("div", { className: "booking-contact" }, [
            el("a", { className: "contact-link", href: telHref(debt.phone), "aria-label": "Call " + debt.customerName }, [icon("phone"), el("span", { text: debt.phone })]),
            whatsapp ? el("a", {
                className: "contact-link",
                href: "https://wa.me/" + whatsapp,
                target: "_blank",
                rel: "noopener noreferrer",
                "aria-label": "WhatsApp " + debt.customerName
            }, [icon("whatsapp"), el("span", { text: "WhatsApp" })]) : null
        ]) : null;

        var actions = el("div", { className: "booking-actions" });
        if (open && can("debts.manage")) {
            actions.appendChild(button("Record payment", "btn-primary", function () { openDebtPayment(debt); }));
            actions.appendChild(button("Change", "btn-ghost", function () { openDebtForm({ debt: debt }); }));
        }
        if (open && can("debts.forgive")) {
            if (debt.paid > 0) actions.appendChild(button("Forgive the rest", "btn-ghost", function () { openDebtClose(debt, "forgive"); }));
            else actions.appendChild(button("Cancel debt", "btn-ghost btn-danger", function () { openDebtClose(debt, "cancel"); }));
        }

        return el("article", { className: "booking debt" + (open ? "" : " is-closed") + (debt.overdue ? " is-late" : ""), "data-id": debt._id }, [main, contact, actions]);
    }

    async function loadDebts(quiet) {
        var request = ++debts.request;
        var list = $("debtList");
        if (!quiet) {
            $("debtCount").textContent = "";
            placeholder(list, "Loading debts…");
        }

        var data = await api("GET", "/admin/debts?show=" + debts.show + (debts.q ? "&q=" + encodeURIComponent(debts.q) : ""));
        if (request !== debts.request) return; // a newer list is on its way

        debts.list = data.debts;
        debtStats(data.summary);

        var n = data.debts.length;
        var left = data.debts.reduce(function (sum, d) { return sum + d.left; }, 0);
        $("debtCount").textContent = {
            open: plural(n, "debt", "debts") + " still owed" + (n ? ", " + formatRwf(left) + " in all" : ""),
            overdue: plural(n, "late debt", "late debts") + (n ? ", " + formatRwf(left) + ": call them" : ""),
            paid: plural(n, "debt", "debts") + " paid in full",
            closed: plural(n, "debt", "debts") + " forgiven or cancelled"
        }[debts.show] + (debts.q ? " for “" + debts.q + "”" : "");

        list.textContent = "";
        if (!n) {
            list.appendChild(el("p", {
                className: "empty",
                text: debts.q ? "Nothing found." : {
                    open: "Nobody owes the inn money.",
                    overdue: "No late debts.",
                    paid: "No debts paid in full yet.",
                    closed: "No debts forgiven or cancelled."
                }[debts.show]
            }));
            return;
        }
        data.debts.forEach(function (debt) { list.appendChild(debtCard(debt, data.today)); });
    }

    document.querySelectorAll("#debtShow [data-show]").forEach(function (b) {
        b.addEventListener("click", function () {
            debts.show = b.getAttribute("data-show");
            document.querySelectorAll("#debtShow [data-show]").forEach(function (other) {
                other.setAttribute("aria-pressed", String(other === b));
            });
            load("business", false);
        });
    });

    var debtTimer = null;
    $("debtSearch").addEventListener("input", function () {
        var box = this;
        clearTimeout(debtTimer);
        debtTimer = setTimeout(function () {
            debts.q = box.value.trim();
            load("business", false);
        }, 350);
    });

    $("addDebtButton").addEventListener("click", function () { openDebtForm({}); });

    async function afterDebtChange(message) {
        toast(message);
        if (current === "business") await load("business", true);
        else if (current === "bookings" || current === "events" || current === "today") await load(current, true);
    }

    /* A new debt (options.from: a booking or event to fill it in from), or changing one (options.debt) */
    function openDebtForm(options) {
        var editing = options.debt || null;
        var from = options.from || null;
        var today = kigaliToday();

        var name = el("input", { id: "debtName", type: "text", maxlength: "80", autocomplete: "off", "data-autofocus": "true" });
        var phone = el("input", { id: "debtPhone", type: "tel", maxlength: "30", autocomplete: "off", placeholder: "078X XXX XXX" });
        var amountBox = moneyInput("debtAmount", "");
        var amount = amountBox.querySelector("input");
        var description = el("input", { id: "debtFor", type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: 2 nights, Deluxe Room; drinks at the bar" });
        var day = el("input", { id: "debtDay", type: "date", max: today, value: today });
        var due = el("input", { id: "debtDue", type: "date" });
        var noteBox = el("input", { id: "debtNote", type: "text", maxlength: "300", autocomplete: "off", placeholder: "For example: works at the district office" });
        var kind = choiceChips("What is it for?", DEBT_KINDS, editing ? editing.kind : from ? from.kind : "restaurant");

        if (editing) {
            name.value = editing.customerName;
            phone.value = editing.phone;
            amount.value = String(editing.amount);
            description.value = editing.description;
            due.value = editing.dueDay;
            noteBox.value = editing.note;
        } else if (from) {
            name.value = from.name || "";
            phone.value = from.phone || "";
            amount.value = from.amount ? String(from.amount) : "";
            description.value = from.description || "";
        }

        var fields = [
            el("div", { className: "sheet-pair" }, [
                sheetField("debtName", "Customer's name", [name]),
                sheetField("debtPhone", "Their phone number (optional)", [phone])
            ])
        ];
        if (from) fields.push(el("p", { className: "sheet-note", text: "For " + (from.kind === "event" ? "event " : "booking ") + from.ref + ". When it is paid in full, the " + (from.kind === "event" ? "event" : "booking") + " is marked paid too." }));
        else if (!editing) fields.push(kind.node);
        fields.push(sheetField("debtFor", "What for (optional)", [description]));
        fields.push(el("div", { className: "sheet-pair" }, [
            sheetField("debtAmount", editing ? "Amount owed in total" : "How much they owe", [amountBox],
                editing && editing.paid ? "They have paid " + formatRwf(editing.paid) + " so far." : null),
            editing ? sheetField("debtDue", "They will pay by (optional)", [due]) : sheetField("debtDay", "Since", [day])
        ]));
        if (!editing) fields.push(sheetField("debtDue", "They will pay by (optional)", [due], "The day they promised. After it, the debt shows as late."));
        fields.push(sheetField("debtNote", "Note (optional)", [noteBox]));

        openSheet({
            kicker: editing ? editing.ref : from ? "Add to debts" : "New debt",
            title: editing ? "Change " + editing.customerName + "'s debt" : "Someone owes the inn money",
            sub: editing ? null : "Record what they owe now; record each payment when it comes.",
            wide: true,
            fields: fields,
            submitText: editing ? "Save changes" : "Save debt",
            onSubmit: async function (ctx) {
                if (name.value.trim().length < 2) return ctx.problem("Write the customer's name.", name);
                if (phone.value.trim() && (phone.value.match(/\d/g) || []).length < 9) return ctx.problem("Check the phone number (at least 9 digits), or leave it empty.", phone);
                var owed = rwfTyped(amount.value);
                if (!(owed >= 1)) return ctx.problem("Write how much they owe, in RWF (a whole number).", amount);
                if (editing && owed <= editing.paid + editing.forgiven) return ctx.problem("They have already paid " + formatRwf(editing.paid) + ". The amount must be more than that.", amount);
                var startDay = editing ? editing.day : day.value;
                if (!editing && (!day.value || day.value > today)) return ctx.problem("Choose when the debt started (today or before).", day);
                if (due.value && due.value < startDay) return ctx.problem("The day they will pay can't be before the debt started.", due);

                var body = {
                    customerName: name.value.trim(),
                    phone: phone.value.trim(),
                    description: description.value.trim(),
                    amount: owed,
                    dueDay: due.value || "",
                    note: noteBox.value.trim()
                };
                if (editing) {
                    await api("PATCH", "/admin/debts/" + editing._id, body);
                    await afterDebtChange(editing.ref + " saved.");
                    return;
                }
                body.day = day.value;
                body.kind = from ? from.kind : kind.value() || "other";
                if (from && from.kind === "event") body.eventId = from.id;
                if (from && from.kind === "room") body.bookingId = from.id;
                var data = await api("POST", "/admin/debts", body);
                await afterDebtChange(data.debt.ref + " saved: " + data.debt.customerName + " owes " + formatRwf(data.debt.amount) + ".");
            }
        });
    }

    function openDebtPayment(debt) {
        var today = kigaliToday();
        var amountBox = moneyInput("payAmount", debt.left);
        var amount = amountBox.querySelector("input");
        amount.setAttribute("data-autofocus", "true");
        var method = choiceChips("How did they pay?", PAY_METHODS, "cash");
        var day = el("input", { id: "payDay", type: "date", min: debt.day, max: today, value: today });
        var noteBox = el("input", { id: "payNote", type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: MoMo reference" });

        openSheet({
            kicker: debt.ref + " · " + debt.customerName,
            title: "Record a payment",
            sub: formatRwf(debt.left) + " left of " + formatRwf(debt.amount) + ". They can pay part of it now and the rest later.",
            fields: [
                el("div", { className: "sheet-pair" }, [
                    sheetField("payAmount", "How much they paid", [amountBox]),
                    sheetField("payDay", "Day", [day])
                ]),
                method.node,
                sheetField("payNote", "Note (optional)", [noteBox])
            ],
            submitText: "Save payment",
            onSubmit: async function (ctx) {
                var paying = rwfTyped(amount.value);
                if (!(paying >= 1)) return ctx.problem("Write how much they paid, in RWF (a whole number).", amount);
                if (paying > debt.left) return ctx.problem("They only owe " + formatRwf(debt.left) + ". Write " + formatRwf(debt.left) + " or less.", amount);
                if (!method.value()) return ctx.problem("Choose how they paid.", { focus: method.focus });
                if (!day.value || day.value > today || day.value < debt.day) return ctx.problem("Choose the day they paid (between " + debtDay(debt.day) + " and today).", day);
                var data = await api("POST", "/admin/debts/" + debt._id + "/payments", { amount: paying, method: method.value(), day: day.value, note: noteBox.value.trim() });
                await afterDebtChange(data.fullyPaid
                    ? debt.customerName + " has paid everything. " + debt.ref + " is closed."
                    : formatRwf(paying) + " saved. " + formatRwf(data.debt.left) + " still to pay.");
            }
        });
    }

    function openDebtClose(debt, how) {
        var reason = el("input", { id: "debtReason", type: "text", maxlength: "200", autocomplete: "off", "data-autofocus": "true",
            placeholder: how === "forgive" ? "For example: regular guest, agreed discount" : "For example: recorded twice" });
        openSheet({
            kicker: debt.ref + " · " + debt.customerName,
            title: how === "forgive" ? "Forgive " + formatRwf(debt.left) + "?" : "Cancel this debt?",
            sub: how === "forgive"
                ? "They paid " + formatRwf(debt.paid) + ". The " + formatRwf(debt.left) + " left will no longer be owed. This can't be undone."
                : "Only for a debt recorded by mistake. It stays in the list as cancelled.",
            fields: [sheetField("debtReason", how === "forgive" ? "Why is it forgiven?" : "Why cancel it?", [reason])],
            submitText: how === "forgive" ? "Forgive the rest" : "Cancel debt",
            onSubmit: async function (ctx) {
                if (reason.value.trim().length < 3) return ctx.problem("Write a short reason.", reason);
                await api("POST", "/admin/debts/" + debt._id + "/" + (how === "forgive" ? "forgive" : "cancel"), { reason: reason.value.trim() });
                await afterDebtChange(how === "forgive" ? debt.ref + ": the rest is forgiven." : debt.ref + " cancelled.");
            }
        });
    }

    /* Excel: every debt (whatever the filter) and every payment */
    $("debtDownload").addEventListener("click", async function () {
        var buttonNode = this;
        buttonNode.disabled = true;
        try {
            var data = await api("GET", "/admin/debts?show=all");
            var X = window.ZDXlsx;
            var H = function (t) { return { v: t, s: "head" }; };
            var M = function (n) { return { v: Math.round(n || 0), s: "money" }; };
            var D = function (day) { return day ? { v: X.excelDay(day), s: "date" } : ""; };
            var STATUS = { open: "Still owed", paid: "Paid", forgiven: "Forgiven", cancelled: "Cancelled" };
            var today = data.today;

            var rows = [
                [{ v: "Zebra Domus Inn · Debts", s: "title" }],
                [{ v: "Made on " + debtDay(today) + ". Still owed: " + formatRwf(data.summary.owed) + " by " + plural(data.summary.customers, "customer", "customers") + ".", s: "subtitle" }],
                [],
                [H("Reference"), H("Customer"), H("Phone"), H("For"), H("Since"), H("Pay by"), H("Owed"), H("Paid"), H("Forgiven"), H("Left"), H("Status"), H("Recorded by")]
            ];
            var first = rows.length + 1;
            data.debts.forEach(function (d) {
                var r = rows.length + 1;
                var forWhat = DEBT_KIND_NAMES[d.kind] + (d.linkedRef ? " " + d.linkedRef : "") + (d.description ? ": " + d.description : "");
                rows.push([d.ref, d.customerName, d.phone, forWhat, D(d.day), D(d.dueDay),
                    M(d.status === "cancelled" ? 0 : d.amount), M(d.paid), M(d.forgiven),
                    { v: d.status === "cancelled" ? 0 : d.left, s: "money", f: d.status === "cancelled" ? "0" : "G" + r + "-H" + r + "-I" + r },
                    STATUS[d.status] + (d.overdue ? " (late)" : ""), d.createdByName]);
            });
            var last = rows.length;
            if (data.debts.length) {
                rows.push([{ v: "Total", s: "total" }, "", "", "", "", ""].concat(["G", "H", "I", "J"].map(function (c) {
                    var sum = data.debts.reduce(function (t, d) {
                        var v = { G: d.status === "cancelled" ? 0 : d.amount, H: d.paid, I: d.forgiven, J: d.status === "cancelled" ? 0 : d.left }[c];
                        return t + v;
                    }, 0);
                    return { v: sum, s: "moneyTotal", f: "SUM(" + c + first + ":" + c + last + ")" };
                })));
            } else {
                rows.push([{ v: "No debts recorded yet.", s: "note" }]);
            }

            var pays = [[{ v: "Payments received on debts", s: "title" }], [], [H("Day"), H("Reference"), H("Customer"), H("Amount"), H("How"), H("Received by"), H("Note")]];
            var pFirst = pays.length + 1;
            data.debts.forEach(function (d) {
                d.payments.forEach(function (p) {
                    pays.push([D(p.day), d.ref, d.customerName, M(p.amount), PAY_METHOD_NAMES[p.method], p.receivedByName, p.note]);
                });
            });
            var pLast = pays.length;
            if (pLast >= pFirst) {
                pays.push([{ v: "Total", s: "total" }, "", "", { v: data.debts.reduce(function (t, d) { return t + d.paid; }, 0), s: "moneyTotal", f: "SUM(D" + pFirst + ":D" + pLast + ")" }]);
            } else {
                pays.push([{ v: "No payments yet.", s: "note" }]);
            }

            X.download("zebra-domus-debts-" + today + ".xlsx", [
                { name: "Debts", cols: [11, 24, 16, 36, 12, 12, 14, 14, 14, 14, 16, 18], rows: rows, footer: "Zebra Domus Inn · Debts" },
                { name: "Payments", cols: [12, 11, 24, 14, 14, 18, 30], rows: pays, footer: "Zebra Domus Inn · Debt payments" }
            ]);
        } catch (error) {
            showLoadError(error);
        } finally {
            buttonNode.disabled = false;
        }
    });

    /* ---------- Business: overview, sales, expenses, money in, debts and reports ----------
       The owner sees everything; the manager records sales, expenses and debts.
       Money in is written by the server when a booking or event is marked paid, a sale is paid
       or a debt payment comes in; "Other money in" is for anything else. */

    var BIZ_TABS = ["overview", "sales", "expenses", "money", "debts", "report"];
    var BIZ_NEEDS = {
        overview: "money.view",
        sales: "sales.record|money.view",
        expenses: "expenses.record|money.view",
        money: "money.view",
        debts: "debts.view",
        report: "money.view"
    };
    var biz = { tab: "", periods: {}, request: 0, report: null };
    var METHOD_OF_BOOKING = { "MTN Mobile Money": "momo", "Airtel Money": "airtel", "Visa/Mastercard": "card", "Pay at the Motel": "cash" };
    var ACCOUNT_NAMES = { cash: "Cash", momo: "MTN MoMo", airtel: "Airtel Money", bank: "Bank" };
    var ACCOUNT_LIST = ["cash", "momo", "airtel", "bank"];
    var SOURCE_NAMES = { booking: "Room booking", event: "Event", sale: "Sale", debt: "Debt payment", other: "Other money in" };
    var EXPENSE_CATEGORIES = ["Salaries and wages", "Electricity and water", "Internet and phone", "Repairs and maintenance",
        "Transport and fuel", "Taxes and fees", "Marketing", "Bank and MoMo charges", "Rent", "Other"];
    var SALE_METHODS = PAY_METHODS.concat([{ value: "credit", label: "On credit" }]);
    var SALE_METHOD_NAMES = { cash: "Cash", momo: "MTN MoMo", airtel: "Airtel Money", card: "Card", bank: "Bank", credit: "On credit" };

    function bizTabAllowed(tab) { return Boolean(BIZ_NEEDS[tab]) && canAny(BIZ_NEEDS[tab]); }

    function defaultBizTab() {
        for (var i = 0; i < BIZ_TABS.length; i += 1) if (bizTabAllowed(BIZ_TABS[i])) return BIZ_TABS[i];
        return "debts";
    }

    function showBizTab(tab) {
        if (!bizTabAllowed(tab)) tab = defaultBizTab();
        biz.tab = tab;
        document.querySelectorAll("[data-biz-tab]").forEach(function (b) {
            var on = b.getAttribute("data-biz-tab") === tab;
            b.setAttribute("aria-pressed", String(on));
            if (on && b.parentNode.scrollWidth > b.parentNode.clientWidth) b.parentNode.scrollLeft = Math.max(0, b.offsetLeft - 24);
        });
        BIZ_TABS.forEach(function (name) { $("biz-" + name).hidden = name !== tab; });
        $("businessIntro").textContent = can("money.view")
            ? "Sales, expenses, money in and out, debts and reports."
            : "Record sales, expenses and customers who owe money.";
    }

    document.querySelectorAll("[data-biz-tab]").forEach(function (b) {
        b.addEventListener("click", function () {
            showBizTab(b.getAttribute("data-biz-tab"));
            load("business", false);
        });
    });

    /* the period of a panel: quick choices or any two dates */
    function bizPeriod(prefix) {
        if (!biz.periods[prefix]) setBizPeriod(prefix, "month");
        return biz.periods[prefix];
    }

    function setBizPeriod(prefix, kind, from, to) {
        var today = kigaliToday();
        var first = today.slice(0, 8) + "01";
        var p = { kind: kind, from: first, to: today };
        if (kind === "today") p.from = today;
        else if (kind === "week") p.from = addDays(today, -6);
        else if (kind === "last-month") {
            var lastDay = addDays(first, -1);
            p.from = lastDay.slice(0, 8) + "01";
            p.to = lastDay;
        } else if (kind === "dates") {
            p.from = from;
            p.to = to;
        }
        biz.periods[prefix] = p;
        var box = document.querySelector('[data-period-for="' + prefix + '"]');
        if (box) {
            box.querySelector("[data-biz-from]").value = p.from;
            box.querySelector("[data-biz-to]").value = p.to;
            box.querySelectorAll("[data-biz-period]").forEach(function (b) {
                b.setAttribute("aria-pressed", String(b.getAttribute("data-biz-period") === kind));
            });
        }
        return p;
    }

    function periodQuery(prefix) {
        var p = bizPeriod(prefix);
        return "from=" + p.from + "&to=" + p.to;
    }

    function periodWords(p) {
        return p.from === p.to ? longDay(p.from) : rangeText(p.from, p.to);
    }

    document.querySelectorAll(".biz-period").forEach(function (box) {
        var prefix = box.getAttribute("data-period-for");
        box.querySelectorAll("[data-biz-period]").forEach(function (b) {
            b.addEventListener("click", function () {
                setBizPeriod(prefix, b.getAttribute("data-biz-period"));
                load("business", false);
            });
        });
        box.querySelectorAll("input[type=date]").forEach(function (input) {
            input.addEventListener("change", function () {
                var from = box.querySelector("[data-biz-from]").value;
                var to = box.querySelector("[data-biz-to]").value;
                if (!from || !to) return;
                if (to < from) {
                    toast("The end date can't be before the start date.", true);
                    return;
                }
                setBizPeriod(prefix, "dates", from, to);
                load("business", false);
            });
        });
    });

    async function loadBusiness(quiet) {
        if (!biz.tab || !bizTabAllowed(biz.tab)) biz.tab = defaultBizTab();
        showBizTab(biz.tab);
        if (biz.tab === "overview") return loadOverview(quiet);
        if (biz.tab === "sales") return loadSales(quiet);
        if (biz.tab === "expenses") return loadExpenses(quiet);
        if (biz.tab === "money") return loadMoneyIn(quiet);
        if (biz.tab === "debts") return loadDebts(quiet);
        return loadBizReport(quiet);
    }

    async function afterBizChange(message) {
        toast(message);
        if (current === "business") await load("business", true);
    }

    function signedMoney(amount) {
        return (amount < 0 ? "−" : "") + formatRwf(Math.abs(Math.round(amount)));
    }

    function profitStat(amount, label, note) {
        var stat = moneyStat(amount, amount < 0 ? label.replace("Profit", "Loss") : label, note);
        stat.classList.add(amount < 0 ? "is-loss" : "is-profit");
        if (amount < 0) stat.classList.add("is-alert");
        return stat;
    }

    function cardTitle(text) { return el("h2", { className: "booking-name", text: text }); }

    /* ----- Overview ----- */

    $("quickSale").addEventListener("click", function () { openSaleForm(); });
    $("quickExpense").addEventListener("click", function () { openExpenseForm(); });
    $("quickReport").addEventListener("click", function () {
        showBizTab("report");
        load("business", false);
    });
    $("quickPurchase").addEventListener("click", async function () {
        try {
            if (!stock.items || !stock.items.length) stock.items = (await api("GET", "/admin/stock/items")).items;
            openPurchaseForm();
        } catch (error) {
            showLoadError(error);
        }
    });

    async function loadOverview(quiet) {
        var box = $("bizOverview");
        if (!quiet) placeholder(box, "Adding up today and this month…");
        var request = ++biz.request;
        var data = await api("GET", "/admin/business/overview");
        if (request !== biz.request) return;
        box.textContent = "";

        var t = data.todayFigures;
        box.appendChild(title("Today"));
        box.appendChild(el("div", { className: "stats money-stats biz-stats" }, [
            moneyStat(t.moneyIn, "Money in", "Paid today"),
            moneyStat(t.moneyOut, "Money out", "Expenses and purchases"),
            moneyStat(t.sales.total, "Sales", plural(t.sales.count, "sale", "sales") + (t.sales.onCredit ? ", " + formatRwf(t.sales.onCredit) + " on credit" : ""))
        ]));

        var m = data.month;
        box.appendChild(title("This month"));
        box.appendChild(el("div", { className: "stats money-stats biz-stats is-four" }, [
            moneyStat(m.moneyIn, "Money in", "Since " + longDay(m.from)),
            moneyStat(m.moneyOut, "Money out", "Expenses and purchases"),
            profitStat(m.profit, "Profit", "Income " + formatRwf(m.income.total) + " less costs " + formatRwf(m.costs.total)),
            moneyStat(m.sales.total, "Sales", plural(m.sales.count, "sale", "sales"))
        ]));

        box.appendChild(title("Money in each account"));
        var accounts = [moneyStat(data.balances.total, "All accounts", data.balances.since ? "Since " + longDay(data.balances.since) : "No starting balances yet")]
            .concat(data.balances.accounts.map(function (a) {
                return moneyStat(a.balance, ACCOUNT_NAMES[a.account], "In " + formatRwf(a.moneyIn) + " · out " + formatRwf(a.moneyOut));
            }));
        box.appendChild(el("div", { className: "stats money-stats biz-stats is-five" }, accounts));
        if (!data.openingSet) {
            box.appendChild(el("div", { className: "biz-callout" }, [
                el("p", { text: "Set what was in cash, MoMo, Airtel Money and the bank on the day you start, so the balances show what you really have." }),
                button("Set starting balances", "btn-primary", openBalancesForm)
            ]));
        }
        if (!data.paymentDetailsSet) {
            box.appendChild(el("div", { className: "biz-callout" }, [
                el("p", { text: "Guests who book with MoMo, Airtel Money or a card are not told how to pay yet. Add the inn's MoMo Pay code, Airtel Money and bank account once, and they see them with the amount and their booking reference." }),
                button("Add how guests pay", "btn-primary", openPaymentDetailsForm)
            ]));
        }

        box.appendChild(title("Right now"));
        var owed = moneyStat(data.debts.owed, "Customers owe", data.debts.count ? plural(data.debts.customers, "customer", "customers") + " · " + plural(data.debts.count, "debt", "debts") : "Nobody owes the inn money");
        owed.classList.add("is-link");
        owed.setAttribute("role", "button");
        owed.tabIndex = 0;
        function goDebts() { showBizTab("debts"); load("business", false); }
        owed.addEventListener("click", goDebts);
        owed.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); goDebts(); } });
        box.appendChild(el("div", { className: "stats money-stats biz-stats is-two" }, [
            owed,
            moneyStat(data.stockValue, "Stock in the store", "At the last price paid")
        ]));

        box.appendChild(title("Latest money in and out"));
        if (!data.recent.length) {
            box.appendChild(emptyNote("Nothing yet. Sales, expenses, purchases and payments appear here."));
        } else {
            box.appendChild(el("ul", { className: "money-feed" }, data.recent.map(function (r) {
                var sign = r.direction === "in" ? "+" : r.direction === "out" ? "−" : "";
                return el("li", { className: "money-feed-row is-" + r.direction }, [
                    el("span", { className: "money-feed-day", text: formatDay(r.day, { day: "numeric", month: "short" }) }),
                    el("span", { className: "money-feed-what" }, [
                        el("strong", { text: r.what }),
                        el("span", { text: r.ref + " · " + (SALE_METHOD_NAMES[r.how] || r.how) })
                    ]),
                    el("span", { className: "money-feed-amount", text: sign + formatRwf(r.amount) + (r.direction === "credit" ? " owed" : "") })
                ]);
            })));
        }
    }

    /* ----- Sales ----- */

    $("addSaleButton").addEventListener("click", function () { openSaleForm(); });

    function saleCard(sale) {
        var done = sale.status === "done";
        var lines = sale.lines.map(function (l) {
            return qty(l.quantity) + (l.unit ? " " + l.unit : "") + " × " + l.itemName + " at " + formatRwf(l.price);
        }).join(" · ");
        var badgeNode = el("span", {
            className: !done ? "badge badge-muted" : sale.paidWith === "credit" ? "badge badge-dashed" : "badge badge-solid",
            text: !done ? "Cancelled" : SALE_METHOD_NAMES[sale.paidWith]
        });
        var details = [
            el("p", { className: "debt-amount" }, [el("strong", { text: formatRwf(sale.total) })]),
            el("p", { className: "booking-room", text: lines }),
            el("p", { className: "booking-dates", text: formatDay(sale.day, { weekday: "short", day: "numeric", month: "short" }) + " · sold by " + (sale.soldByName || "someone") }),
            sale.customerName ? el("p", { className: "booking-meta", text: (sale.paidWith === "credit" ? "On credit to " : "Customer: ") + sale.customerName + (sale.phone ? " · " + sale.phone : "") }) : null,
            sale.cost !== undefined && done ? el("p", { className: "booking-meta", text: "Cost " + formatRwf(sale.cost) + " · profit " + signedMoney(sale.profit) }) : null,
            sale.note ? el("p", { className: "booking-meta", text: "Note: " + sale.note }) : null,
            !done ? el("p", { className: "booking-meta", text: "Cancelled by " + sale.cancelledByName + ": " + sale.reason }) : null
        ];
        var actions = el("div", { className: "booking-actions" });
        if (done && can("sales.cancel")) {
            actions.appendChild(button("Cancel sale", "btn-ghost btn-danger", function () {
                openReasonForm({
                    kicker: sale.ref,
                    title: "Cancel this sale?",
                    sub: "The items go back into the store, and the " + (sale.paidWith === "credit" ? "debt is cancelled." : formatRwf(sale.total) + " comes off the money in."),
                    label: "Why cancel it?",
                    placeholder: "For example: rung up twice",
                    submitText: "Cancel sale",
                    onSave: async function (reason) {
                        await api("POST", "/admin/business/sales/" + sale._id + "/cancel", { reason: reason });
                        await afterBizChange(sale.ref + " cancelled. The items are back in the store.");
                    }
                });
            }));
        }
        return el("article", { className: "booking biz-card" + (done ? "" : " is-closed") }, [
            el("div", { className: "booking-main" }, [
                el("div", { className: "booking-top" }, [cardTitle(sale.ref), el("div", { className: "badges" }, [badgeNode])]),
                el("div", { className: "booking-details" }, details)
            ]),
            actions
        ]);
    }

    async function loadSales(quiet) {
        var list = $("salesList");
        if (!quiet) placeholder(list, "Loading sales…");
        var request = ++biz.request;
        var data = await api("GET", "/admin/business/sales?" + periodQuery("sales"));
        if (request !== biz.request) return;
        var t = data.totals;

        var box = $("salesSummary");
        box.textContent = "";
        var stats = [
            moneyStat(t.total, "Sales", plural(t.count, "sale", "sales") + " · " + periodWords(bizPeriod("sales"))),
            moneyStat(t.onCredit, "On credit", "Still to be paid through Debts")
        ];
        if (t.profit !== undefined) stats.push(profitStat(t.profit, "Profit on sales", "Sales less what the items cost"));
        box.appendChild(el("div", { className: "stats money-stats biz-stats" }, stats));
        if (data.top.length) {
            box.appendChild(dataTable("What sold most", [{ head: "Item", left: true }, { head: "Sold" }, { head: "Money" }],
                data.top.map(function (r) { return [r.itemName, qty(r.quantity) + (r.unit ? " " + r.unit : ""), formatRwf(r.total)]; }), null, "stack"));
        }

        $("salesCount").textContent = plural(data.sales.length, "sale", "sales") + " in " + periodWords(bizPeriod("sales"));
        list.textContent = "";
        if (!data.sales.length) {
            list.appendChild(el("p", { className: "empty", text: "No sales in this period." }));
            return;
        }
        data.sales.forEach(function (sale) { list.appendChild(saleCard(sale)); });
    }

    /* A new sale: items from the store (the price comes from the item) and meals or services */
    async function openSaleForm() {
        var items;
        try {
            items = (await api("GET", "/admin/business/sales/items")).items;
        } catch (error) {
            toast(error.message, true);
            return;
        }
        var today = kigaliToday();
        var MEAL = "__meal";
        var linesBox = el("div", { className: "sale-lines" });
        var totalLine = el("p", { className: "purchase-total", "aria-live": "polite" });
        var count = 0;

        function itemOf(id) { return items.filter(function (i) { return i._id === id; })[0] || null; }

        function addLine() {
            count += 1;
            var id = "saleLine" + count;
            var select = el("select", { id: id + "-item", className: "sale-item" }, [el("option", { value: "", text: "Choose…" })]
                .concat(items.filter(function (i) { return i.quantity > 0; }).map(function (i) {
                    return el("option", { value: i._id, text: i.name + " (" + qty(i.quantity) + " " + i.unit + " left)" + (i.salePrice ? " · " + formatRwf(i.salePrice) : "") });
                }))
                .concat([el("option", { value: MEAL, text: "A meal or service (not from the store)" })]));
            var name = el("input", { id: id + "-name", type: "text", maxlength: "80", autocomplete: "off", placeholder: "For example: lunch, laundry" });
            var nameField = sheetField(id + "-name", "What was sold", [name]);
            nameField.hidden = true;
            var quantity = el("input", { id: id + "-qty", type: "text", inputmode: "decimal", autocomplete: "off", value: "1" });
            var unit = el("span", { className: "input-unit", text: "" });
            var price = el("input", { id: id + "-price", type: "text", inputmode: "numeric", autocomplete: "off" });
            var lineTotal = el("p", { className: "sale-line-total", "aria-live": "polite" });
            var row = el("div", { className: "sale-line" }, [
                sheetField(id + "-item", "Item " + count, [select]),
                nameField,
                el("div", { className: "sheet-pair sale-line-numbers" }, [
                    sheetField(id + "-qty", "How many", [el("div", { className: "input-with-unit" }, [quantity, unit])]),
                    sheetField(id + "-price", "Price for one", [el("div", { className: "input-with-unit" }, [price, el("span", { className: "input-unit", text: "RWF" })])])
                ]),
                lineTotal
            ]);
            if (count > 1) {
                row.appendChild(el("button", { type: "button", className: "btn btn-ghost btn-small sale-remove", text: "Remove", "aria-label": "Remove item " + count, onclick: function () { row.remove(); showTotal(); } }));
            }
            select.addEventListener("change", function () {
                var item = itemOf(select.value);
                nameField.hidden = select.value !== MEAL;
                unit.textContent = item ? item.unit : "";
                if (item && item.salePrice) price.value = String(item.salePrice);
                if (select.value === MEAL) name.focus();
                showTotal();
            });
            [quantity, price, name].forEach(function (input) { input.addEventListener("input", showTotal); });
            linesBox.appendChild(row);
            return select;
        }

        function readLines() {
            return Array.prototype.map.call(linesBox.querySelectorAll(".sale-line"), function (row) {
                var select = row.querySelector(".sale-item");
                var inputs = row.querySelectorAll("input");
                return {
                    row: row,
                    select: select,
                    item: itemOf(select.value),
                    meal: select.value === MEAL,
                    nameInput: inputs[0],
                    qtyInput: inputs[1],
                    priceInput: inputs[2],
                    quantity: readNumber(inputs[1].value),
                    price: rwfTyped(inputs[2].value)
                };
            });
        }

        function showTotal() {
            var total = 0;
            readLines().forEach(function (l) {
                var ok = (l.item || l.meal) && l.quantity > 0 && l.price > 0;
                l.row.querySelector(".sale-line-total").textContent = ok ? "= " + formatRwf(Math.round(l.quantity * l.price)) : "";
                if (ok) total += l.quantity * l.price;
            });
            totalLine.textContent = "Total: " + formatRwf(Math.round(total));
        }

        var paid = choiceChips("How did they pay?", SALE_METHODS, "cash");
        var customer = el("input", { id: "saleCustomer", type: "text", maxlength: "80", autocomplete: "off" });
        var phone = el("input", { id: "salePhone", type: "tel", maxlength: "30", autocomplete: "off", placeholder: "078X XXX XXX" });
        var due = el("input", { id: "saleDue", type: "date", min: today });
        var day = el("input", { id: "saleDay", type: "date", max: today, value: today });
        var note = el("input", { id: "saleNote", type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: room 4" });
        var customerField = sheetField("saleCustomer", "Customer (optional)", [customer]);
        var creditBox = el("div", { className: "sheet-pair" }, [
            sheetField("salePhone", "Their phone number", [phone]),
            sheetField("saleDue", "They will pay by (optional)", [due])
        ]);

        function showCredit() {
            var credit = paid.value() === "credit";
            creditBox.hidden = !credit;
            customerField.querySelector("label").textContent = credit ? "Customer's name (they owe it)" : "Customer (optional)";
        }
        paid.onChange(showCredit);

        addLine().setAttribute("data-autofocus", "true");
        showTotal();
        showCredit();

        openSheet({
            kicker: "New sale",
            title: "What was sold?",
            sub: "Items from the store go out of the stock. Paid now: the money is recorded. On credit: the customer's debt is opened.",
            wide: true,
            fields: [
                linesBox,
                el("button", { type: "button", className: "btn btn-ghost add-line-big", text: "+ Add another item", onclick: function () { addLine().focus(); } }),
                totalLine,
                paid.node,
                customerField,
                creditBox,
                el("div", { className: "sheet-pair" }, [
                    sheetField("saleDay", "Day", [day]),
                    sheetField("saleNote", "Note (optional)", [note])
                ])
            ],
            submitText: "Save sale",
            onSubmit: async function (ctx) {
                var body = { day: day.value, paidWith: paid.value(), customerName: customer.value.trim(), phone: phone.value.trim(), note: note.value.trim(), lines: [] };
                var lines = readLines();
                for (var i = 0; i < lines.length; i += 1) {
                    var l = lines[i];
                    if (!l.select.value) {
                        if (lines.length > 1 && !l.qtyInput.value.trim() && !l.priceInput.value.trim()) continue;
                        return ctx.problem("Choose what was sold.", l.select);
                    }
                    if (l.meal && l.nameInput.value.trim().length < 2) return ctx.problem("Write what was sold (for example: lunch).", l.nameInput);
                    if (!(l.quantity > 0)) return ctx.problem("Write how many.", l.qtyInput);
                    if (l.item && isWholeUnit(l.item.unit) && !Number.isInteger(l.quantity)) return ctx.problem(l.item.name + " is counted in " + l.item.unit + ": use a whole number.", l.qtyInput);
                    if (l.item && l.quantity > l.item.quantity) return ctx.problem("Only " + qty(l.item.quantity) + " " + l.item.unit + " of " + l.item.name + " in the store.", l.qtyInput);
                    if (!(l.price >= 1)) return ctx.problem("Write the price for one (whole RWF).", l.priceInput);
                    body.lines.push(l.meal ? { name: l.nameInput.value.trim(), quantity: l.quantity, price: l.price } : { itemId: l.item._id, quantity: l.quantity, price: l.price });
                }
                if (!body.lines.length) return ctx.problem("Add at least one thing sold.", lines[0].select);
                if (!body.paidWith) return ctx.problem("Choose how they paid.", { focus: paid.focus });
                if (body.paidWith === "credit") {
                    if (body.customerName.length < 2) return ctx.problem("On credit: write the customer's name.", customer);
                    if (due.value) body.dueDay = due.value;
                }
                if (body.phone && (body.phone.match(/\d/g) || []).length < 9) return ctx.problem("Check the phone number, or leave it empty.", phone);
                if (!day.value || day.value > today) return ctx.problem("Choose the day of the sale (today or before).", day);
                var data = await api("POST", "/admin/business/sales", body);
                await afterBizChange(data.sale.ref + " saved: " + formatRwf(data.sale.total) +
                    (data.sale.paidWith === "credit" ? " on credit to " + data.sale.customerName + " (added to Debts)." : " (" + SALE_METHOD_NAMES[data.sale.paidWith] + ")."));
                if (current === "stock") await load("stock", true);
            }
        });
    }

    /* ----- Expenses ----- */

    $("addExpenseButton").addEventListener("click", function () { openExpenseForm(); });

    function expenseCard(x) {
        var done = x.status === "done";
        var actions = el("div", { className: "booking-actions" });
        if (done && can("expenses.cancel")) {
            actions.appendChild(button("Cancel expense", "btn-ghost btn-danger", function () {
                openReasonForm({
                    kicker: x.ref,
                    title: "Cancel this expense?",
                    sub: formatRwf(x.amount) + " for " + x.category.toLowerCase() + " will no longer count.",
                    label: "Why cancel it?",
                    placeholder: "For example: recorded twice",
                    submitText: "Cancel expense",
                    onSave: async function (reason) {
                        await api("POST", "/admin/business/expenses/" + x._id + "/cancel", { reason: reason });
                        await afterBizChange(x.ref + " cancelled.");
                    }
                });
            }));
        }
        return el("article", { className: "booking biz-card" + (done ? "" : " is-closed") }, [
            el("div", { className: "booking-main" }, [
                el("div", { className: "booking-top" }, [cardTitle(x.category), el("div", { className: "badges" }, [
                    el("span", { className: done ? "badge" : "badge badge-muted", text: done ? SALE_METHOD_NAMES[x.paidWith] : "Cancelled" })
                ])]),
                el("div", { className: "booking-details" }, [
                    el("p", { className: "debt-amount" }, [el("strong", { text: formatRwf(x.amount) }), document.createTextNode(x.paidTo ? " to " + x.paidTo : "")]),
                    el("p", { className: "booking-dates", text: formatDay(x.day, { weekday: "short", day: "numeric", month: "short" }) + " · " + x.ref + " · recorded by " + (x.createdByName || "someone") }),
                    x.note ? el("p", { className: "booking-meta", text: "Note: " + x.note }) : null,
                    !done ? el("p", { className: "booking-meta", text: "Cancelled by " + x.cancelledByName + ": " + x.reason }) : null
                ])
            ]),
            actions
        ]);
    }

    async function loadExpenses(quiet) {
        var list = $("expensesList");
        if (!quiet) placeholder(list, "Loading expenses…");
        var request = ++biz.request;
        var data = await api("GET", "/admin/business/expenses?" + periodQuery("expenses"));
        if (request !== biz.request) return;
        var t = data.totals;
        var box = $("expensesSummary");
        box.textContent = "";
        box.appendChild(el("div", { className: "stats money-stats biz-stats" }, [
            moneyStat(t.total, "Expenses", plural(t.count, "expense", "expenses") + " · " + periodWords(bizPeriod("expenses")))
        ].concat(ACCOUNT_LIST.filter(function (a) { return t.byAccount[a]; }).slice(0, 2).map(function (a) {
            return moneyStat(t.byAccount[a], "Paid from " + ACCOUNT_NAMES[a], "");
        }))));
        var cats = Object.keys(t.byCategory).sort(function (a, b) { return t.byCategory[b] - t.byCategory[a]; });
        if (cats.length) {
            box.appendChild(dataTable("Expenses by what they were for", [{ head: "What for", left: true }, { head: "Money" }, { head: "Share" }],
                cats.map(function (c) { return [c, formatRwf(t.byCategory[c]), Math.round(t.byCategory[c] / t.total * 100) + "%"]; }),
                ["Total", formatRwf(t.total), "100%"], "stack"));
        }
        $("expensesCount").textContent = plural(data.expenses.length, "expense", "expenses") + " in " + periodWords(bizPeriod("expenses"));
        list.textContent = "";
        if (!data.expenses.length) {
            list.appendChild(el("p", { className: "empty", text: "No expenses in this period." }));
            return;
        }
        data.expenses.forEach(function (x) { list.appendChild(expenseCard(x)); });
    }

    function openExpenseForm() {
        var today = kigaliToday();
        var category = el("select", { id: "expenseCategory", "data-autofocus": "true" }, [el("option", { value: "", text: "Choose…" })].concat(
            EXPENSE_CATEGORIES.map(function (c) { return el("option", { value: c, text: c }); })));
        var amountBox = moneyInput("expenseAmount", "");
        var amount = amountBox.querySelector("input");
        var paid = choiceChips("How was it paid?", PAY_METHODS, "cash");
        var paidTo = el("input", { id: "expensePaidTo", type: "text", maxlength: "80", autocomplete: "off", placeholder: "For example: REG, the plumber" });
        var day = el("input", { id: "expenseDay", type: "date", max: today, value: today });
        var note = el("input", { id: "expenseNote", type: "text", maxlength: "300", autocomplete: "off", placeholder: "For example: November bill" });
        openSheet({
            kicker: "Add expense",
            title: "Money paid out",
            sub: "For running the inn: bills, salaries, repairs… Stock bought for the store is a purchase instead.",
            wide: true,
            fields: [
                el("div", { className: "sheet-pair" }, [
                    sheetField("expenseCategory", "What was it for?", [category]),
                    sheetField("expenseAmount", "How much", [amountBox])
                ]),
                paid.node,
                el("div", { className: "sheet-pair" }, [
                    sheetField("expensePaidTo", "Paid to (optional)", [paidTo]),
                    sheetField("expenseDay", "Day", [day])
                ]),
                sheetField("expenseNote", "Note (optional)", [note])
            ],
            submitText: "Save expense",
            onSubmit: async function (ctx) {
                if (!category.value) return ctx.problem("Choose what the money was for.", category);
                var value = rwfTyped(amount.value);
                if (!(value >= 1)) return ctx.problem("Write how much was paid, in RWF (a whole number).", amount);
                if (!paid.value()) return ctx.problem("Choose how it was paid.", { focus: paid.focus });
                if (category.value === "Other" && !paidTo.value.trim() && !note.value.trim()) return ctx.problem("For \"Other\", write who was paid or a note.", paidTo);
                if (!day.value || day.value > today) return ctx.problem("Choose the day (today or before).", day);
                var data = await api("POST", "/admin/business/expenses", { category: category.value, amount: value, paidWith: paid.value(), paidTo: paidTo.value.trim(), day: day.value, note: note.value.trim() });
                await afterBizChange(data.expense.ref + " saved: " + formatRwf(data.expense.amount) + " for " + data.expense.category.toLowerCase() + ".");
            }
        });
    }

    /* ----- Money in ----- */

    $("addMoneyButton").addEventListener("click", function () { openMoneyInForm(); });
    $("balancesButton").addEventListener("click", function () { openBalancesForm(); });
    $("payDetailsButton").addEventListener("click", function () { openPaymentDetailsForm(); });

    function moneyRow(m) {
        var active = m.status === "active";
        var from = SOURCE_NAMES[m.source] + (m.sourceRef ? " " + m.sourceRef : "");
        var actions = el("div", { className: "booking-actions" });
        if (active && m.source === "other") {
            actions.appendChild(button("Cancel", "btn-ghost btn-danger", function () {
                openReasonForm({
                    kicker: m.ref,
                    title: "Cancel this money in?",
                    sub: formatRwf(m.amount) + " for " + m.description + " will no longer count.",
                    label: "Why cancel it?",
                    placeholder: "For example: recorded twice",
                    submitText: "Cancel money in",
                    onSave: async function (reason) {
                        await api("POST", "/admin/business/money-in/" + m._id + "/cancel", { reason: reason });
                        await afterBizChange(m.ref + " cancelled.");
                    }
                });
            }));
        }
        return el("article", { className: "booking biz-card" + (active ? "" : " is-closed") }, [
            el("div", { className: "booking-main" }, [
                el("div", { className: "booking-top" }, [cardTitle(formatRwf(m.amount)), el("div", { className: "badges" }, [
                    el("span", { className: active ? "badge" : "badge badge-muted", text: active ? ACCOUNT_NAMES[m.account] : "Taken back" })
                ])]),
                el("div", { className: "booking-details" }, [
                    el("p", { className: "booking-room", text: m.description || from }),
                    el("p", { className: "booking-dates", text: formatDay(m.day, { weekday: "short", day: "numeric", month: "short" }) + " · " + from + (m.customerName ? " · " + m.customerName : "") }),
                    el("p", { className: "booking-ref", text: m.ref + " · " + SALE_METHOD_NAMES[m.paidWith] + " · recorded by " + (m.createdByName || "someone") }),
                    m.note ? el("p", { className: "booking-meta", text: "Note: " + m.note }) : null,
                    !active ? el("p", { className: "booking-meta", text: "Taken back" + (m.voidedByName ? " by " + m.voidedByName : "") + ": " + m.voidReason }) : null
                ])
            ]),
            actions
        ]);
    }

    async function loadMoneyIn(quiet) {
        var list = $("moneyList");
        if (!quiet) placeholder(list, "Loading money in…");
        var request = ++biz.request;
        var data = await api("GET", "/admin/business/money-in?" + periodQuery("money"));
        if (request !== biz.request) return;
        var t = data.totals;
        var box = $("moneySummary");
        box.textContent = "";
        box.appendChild(el("div", { className: "stats money-stats biz-stats is-five" }, [
            moneyStat(t.total, "Money in", plural(t.count, "payment", "payments") + " · " + periodWords(bizPeriod("money")))
        ].concat(ACCOUNT_LIST.map(function (a) { return moneyStat(t.byAccount[a], ACCOUNT_NAMES[a], "Received"); }))));
        var sources = Object.keys(t.bySource);
        if (sources.length) {
            box.appendChild(dataTable("Where the money came from", [{ head: "From", left: true }, { head: "Money" }],
                sources.sort(function (a, b) { return t.bySource[b] - t.bySource[a]; }).map(function (k) { return [SOURCE_NAMES[k] || k, formatRwf(t.bySource[k])]; }),
                ["Total", formatRwf(t.total)], "stack"));
        }
        $("moneyCount").textContent = plural(data.entries.length, "payment", "payments") + " in " + periodWords(bizPeriod("money"));
        list.textContent = "";
        if (!data.entries.length) {
            list.appendChild(el("p", { className: "empty", text: "No money came in during this period." }));
            return;
        }
        data.entries.forEach(function (m) { list.appendChild(moneyRow(m)); });
    }

    function openMoneyInForm() {
        var today = kigaliToday();
        var amountBox = moneyInput("moneyAmount", "");
        var amount = amountBox.querySelector("input");
        amount.setAttribute("data-autofocus", "true");
        var paid = choiceChips("How was it paid?", PAY_METHODS, "cash");
        var what = el("input", { id: "moneyWhat", type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: laundry for a guest, hall rent" });
        var who = el("input", { id: "moneyWho", type: "text", maxlength: "80", autocomplete: "off" });
        var day = el("input", { id: "moneyDay", type: "date", max: today, value: today });
        openSheet({
            kicker: "Other money in",
            title: "Money received",
            sub: "Bookings, events, sales and debt payments are recorded by themselves. Use this for anything else.",
            wide: true,
            fields: [
                el("div", { className: "sheet-pair" }, [
                    sheetField("moneyAmount", "How much", [amountBox]),
                    sheetField("moneyDay", "Day", [day])
                ]),
                sheetField("moneyWhat", "What for", [what]),
                paid.node,
                sheetField("moneyWho", "From (optional)", [who])
            ],
            submitText: "Save money in",
            onSubmit: async function (ctx) {
                var value = rwfTyped(amount.value);
                if (!(value >= 1)) return ctx.problem("Write how much came in, in RWF (a whole number).", amount);
                if (what.value.trim().length < 3) return ctx.problem("Write what the money is for.", what);
                if (!paid.value()) return ctx.problem("Choose how it was paid.", { focus: paid.focus });
                if (!day.value || day.value > today) return ctx.problem("Choose the day (today or before).", day);
                var data = await api("POST", "/admin/business/money-in", { amount: value, paidWith: paid.value(), description: what.value.trim(), customerName: who.value.trim(), day: day.value });
                await afterBizChange(data.entry.ref + " saved: " + formatRwf(data.entry.amount) + ".");
            }
        });
    }

    async function openBalancesForm() {
        var data;
        try {
            data = await api("GET", "/admin/business/balances");
        } catch (error) {
            toast(error.message, true);
            return;
        }
        var today = kigaliToday();
        var o = data.opening;
        var day = el("input", { id: "openingDay", type: "date", max: today, value: o ? o.day : today.slice(0, 8) + "01" });
        var boxes = ACCOUNT_LIST.map(function (a) {
            var box = moneyInput("opening-" + a, o ? o[a] : "");
            return { account: a, box: box, input: box.querySelector("input") };
        });
        boxes[0].input.setAttribute("data-autofocus", "true");
        var fields = [sheetField("openingDay", "On the day", [day], "Money in and out from this day on is added to these.")];
        for (var i = 0; i < boxes.length; i += 2) {
            fields.push(el("div", { className: "sheet-pair" }, boxes.slice(i, i + 2).map(function (b) {
                return sheetField("opening-" + b.account, ACCOUNT_NAMES[b.account], [b.box]);
            })));
        }
        if (o) fields.push(el("p", { className: "sheet-note", text: "Set by " + o.setByName + " for " + longDay(o.day) + ". Saving again replaces them; the old ones stay in the audit." }));
        openSheet({
            kicker: "Money in each account",
            title: "Starting balances",
            sub: "What was in cash, MoMo, Airtel Money and the bank on the day you start keeping the money here.",
            wide: true,
            fields: fields,
            submitText: "Save balances",
            onSubmit: async function (ctx) {
                if (!day.value || day.value > today) return ctx.problem("Choose the day (today or before).", day);
                var body = { day: day.value };
                for (var j = 0; j < boxes.length; j += 1) {
                    var raw = boxes[j].input.value.trim();
                    var value = raw === "" ? 0 : rwfTyped(raw);
                    if (!(value >= 0)) return ctx.problem("Write a whole number of RWF (0 if empty).", boxes[j].input);
                    body[boxes[j].account] = value;
                }
                var saved = await api("PUT", "/admin/business/balances", body);
                await afterBizChange("Starting balances saved. All accounts now: " + formatRwf(saved.now.total) + ".");
            }
        });
    }

    /* How guests pay: the inn's MoMo Pay code, Airtel Money and bank account.
       A guest sees them right after booking with MoMo, Airtel Money or a card,
       with the amount and the booking reference. */
    async function openPaymentDetailsForm() {
        var data;
        try {
            data = await api("GET", "/admin/business/payment-details");
        } catch (error) {
            toast(error.message, true);
            return;
        }
        var d = data.details;
        function box(id, value, extra) {
            return el("input", Object.assign({ id: id, type: "text", autocomplete: "off", value: value || "" }, extra || {}));
        }
        var number = { inputmode: "numeric", maxlength: "20" };
        var dial = { inputmode: "tel", maxlength: "40", placeholder: "*182*…#", spellcheck: "false" };
        var momoCode = box("payMomoCode", d.momo.code, Object.assign({ "data-autofocus": "true" }, number));
        var momoName = box("payMomoName", d.momo.name, { maxlength: "60" });
        var momoDial = box("payMomoDial", d.momo.shortcut, dial);
        var airtelCode = box("payAirtelCode", d.airtel.code, Object.assign({ inputmode: "tel" }, { maxlength: "20" }));
        var airtelName = box("payAirtelName", d.airtel.name, { maxlength: "60" });
        var airtelDial = box("payAirtelDial", d.airtel.shortcut, dial);
        var bankName = box("payBankName", d.bank.name, { maxlength: "60", placeholder: "For example: Bank of Kigali" });
        var accountName = box("payAccountName", d.bank.accountName, { maxlength: "80" });
        var accountNumber = box("payAccountNumber", d.bank.accountNumber, { inputmode: "numeric", maxlength: "30" });

        function group(id, heading, children) {
            return el("section", { className: "sheet-group", "aria-labelledby": id }, [el("h3", { className: "sheet-group-title", id: id, text: heading })].concat(children));
        }
        var dialHelp = "Optional. Only what MTN or Airtel gave you, exactly. On a phone, guests can tap it to dial.";
        var fields = [
            group("payMomoTitle", "MTN MoMo Pay", [
                el("div", { className: "sheet-pair" }, [
                    sheetField("payMomoCode", "MoMo Pay code", [momoCode]),
                    sheetField("payMomoName", "Name guests will see", [momoName], "The name their phone shows before the PIN.")
                ]),
                sheetField("payMomoDial", "Number to dial", [momoDial], dialHelp)
            ]),
            group("payAirtelTitle", "Airtel Money", [
                el("div", { className: "sheet-pair" }, [
                    sheetField("payAirtelCode", "Airtel Money code or number", [airtelCode]),
                    sheetField("payAirtelName", "Name guests will see", [airtelName])
                ]),
                sheetField("payAirtelDial", "Number to dial", [airtelDial], dialHelp)
            ]),
            group("payBankTitle", "Bank transfer (shown to guests who chose a card)", [
                sheetField("payBankName", "Bank", [bankName]),
                el("div", { className: "sheet-pair" }, [
                    sheetField("payAccountName", "Name on the account", [accountName]),
                    sheetField("payAccountNumber", "Account number", [accountNumber])
                ])
            ]),
            el("p", { className: "sheet-note", text: "Leave a part empty if the inn does not use it: those guests are told the inn will contact them." +
                (d.updatedByName ? " Last saved by " + d.updatedByName + " on " + longDay(String(d.updatedAt).slice(0, 10)) + ". The old details stay in the audit." : "") })
        ];
        openSheet({
            kicker: "Money in",
            title: "How guests pay",
            sub: "Guests see these right after they book, with the amount and their booking reference. Mark the booking as paid when the money arrives.",
            wide: true,
            fields: fields,
            submitText: "Save",
            onSubmit: async function (ctx) {
                var wallets = [
                    { label: "MoMo Pay", code: momoCode, name: momoName, dial: momoDial },
                    { label: "Airtel Money", code: airtelCode, name: airtelName, dial: airtelDial }
                ];
                for (var i = 0; i < wallets.length; i += 1) {
                    var w = wallets[i];
                    var any = w.code.value.trim() || w.name.value.trim() || w.dial.value.trim();
                    if (!any) continue;
                    if (!/^[0-9+ ]{3,20}$/.test(w.code.value.trim())) return ctx.problem(w.label + ": write the code or number (numbers only).", w.code);
                    if (w.name.value.trim().length < 2) return ctx.problem(w.label + ": write the name guests will see on their phone.", w.name);
                    var typed = w.dial.value.replace(/\s/g, "");
                    if (typed && !/^\*[0-9*]{2,38}#$/.test(typed)) return ctx.problem(w.label + ": the number to dial starts with * and ends with #.", w.dial);
                }
                var bankAny = bankName.value.trim() || accountName.value.trim() || accountNumber.value.trim();
                if (bankAny) {
                    if (bankName.value.trim().length < 2) return ctx.problem("Bank: write the bank's name.", bankName);
                    if (accountName.value.trim().length < 2) return ctx.problem("Bank: write the name on the account.", accountName);
                    if (!/^[0-9 -]{5,30}$/.test(accountNumber.value.trim())) return ctx.problem("Bank: write the account number (numbers only).", accountNumber);
                }
                await api("PUT", "/admin/business/payment-details", {
                    momo: { code: momoCode.value, name: momoName.value, shortcut: momoDial.value },
                    airtel: { code: airtelCode.value, name: airtelName.value, shortcut: airtelDial.value },
                    bank: { name: bankName.value, accountName: accountName.value, accountNumber: accountNumber.value }
                });
                await afterBizChange("Saved. Guests now see how to pay after they book.");
            }
        });
    }

    /* ----- Shared small forms ----- */

    function openReasonForm(options) {
        var reason = el("input", { id: "bizReason", type: "text", maxlength: "200", autocomplete: "off", "data-autofocus": "true", placeholder: options.placeholder || "" });
        openSheet({
            kicker: options.kicker,
            title: options.title,
            sub: options.sub,
            fields: [sheetField("bizReason", options.label || "Why?", [reason])],
            submitText: options.submitText || "Save",
            onSubmit: async function (ctx) {
                if (reason.value.trim().length < 3) return ctx.problem("Write a short reason.", reason);
                await options.onSave(reason.value.trim());
            }
        });
    }

    /* "Mark as paid" on a booking or an event: how much, how, and when (recorded as money in) */
    function openPaidForm(options) {
        var today = kigaliToday();
        var amountBox = moneyInput("paidAmount", options.amount || "");
        var amount = amountBox.querySelector("input");
        amount.setAttribute("data-autofocus", "true");
        var method = choiceChips("How did they pay?", PAY_METHODS, options.method || "cash");
        var day = el("input", { id: "paidDay", type: "date", max: today, value: today });
        openSheet({
            kicker: options.kicker,
            title: options.title,
            sub: "Recorded as money in, in the account it was paid to.",
            fields: [
                el("div", { className: "sheet-pair" }, [
                    sheetField("paidAmount", "How much they paid", [amountBox]),
                    sheetField("paidDay", "Day", [day])
                ]),
                method.node
            ],
            submitText: "Mark as paid",
            onSubmit: async function (ctx) {
                var value = rwfTyped(amount.value);
                if (!(value >= 1)) return ctx.problem("Write how much they paid, in RWF (a whole number).", amount);
                if (!method.value()) return ctx.problem("Choose how they paid.", { focus: method.focus });
                if (!day.value || day.value > today) return ctx.problem("Choose the day they paid (today or before).", day);
                closeSheet();
                await options.onSave({ amount: value, method: method.value(), day: day.value });
            }
        });
    }

    /* ----- Reports: profit or loss, money in and out, balances ----- */

    $("bizPrint").addEventListener("click", function () {
        if (!buildBizPrint()) return;
        window.print();
        setTimeout(function () {
            var page = $("printReport");
            if (page) page.remove();
        }, 500);
    });

    $("bizDownload").addEventListener("click", function () {
        if (!biz.report) return;
        window.ZDXlsx.download("zebra-domus-business-report-" + biz.report.from + "-to-" + biz.report.to + ".xlsx", bizExcel(biz.report));
    });

    function costLines(r) {
        var c = r.costs;
        return [
            ["Cost of the items sold", c.sold],
            ["Stock used by the departments", c.used],
            ["Stock written off and missing at counts", c.writtenOff + c.countDifferences],
            ["Expenses", c.expenses],
            ["Credit sales forgiven", c.forgiven]
        ];
    }

    function incomeLines(r) {
        return [["Rooms", r.income.rooms], ["Events", r.income.events], ["Sales", r.income.sales], ["Other money in", r.income.other]];
    }

    // what the money went on: the stock costs, then each kind of expense
    function costBars(r) {
        var rows = [
            { label: "Items sold (their cost)", value: r.costs.sold },
            { label: "Stock used", value: r.costs.used },
            { label: "Thrown away or missing", value: r.costs.writtenOff + r.costs.countDifferences },
            { label: "Credit sales forgiven", value: r.costs.forgiven }
        ];
        Object.keys(r.expensesByCategory).forEach(function (c) { rows.push({ label: c, value: r.expensesByCategory[c] }); });
        return rows;
    }

    async function loadBizReport(quiet) {
        var box = $("bizReport");
        var more = $("bizReportMore");
        if (!quiet) placeholder(box, "Adding up the period…");
        var request = ++biz.request;
        var r = await api("GET", "/admin/business/report?" + periodQuery("report"));
        if (request !== biz.request) return;
        biz.report = r;
        box.textContent = "";
        more.textContent = "";

        // at a glance
        box.appendChild(el("h2", { className: "section-title" }, [
            document.createTextNode(r.profit < 0 ? "Loss" : "Profit"),
            el("span", { className: "audit-range", text: periodWords(r) })
        ]));
        var change = changeShort(r.profit, r.before.profit);
        box.appendChild(el("div", { className: "stats money-stats biz-stats" }, [
            moneyStat(r.income.total, "Money earned", changeShort(r.income.total, r.before.income) ? changeShort(r.income.total, r.before.income) + " vs the period before" : "Rooms, events, sales"),
            moneyStat(r.costs.total, "Costs", changeShort(r.costs.total, r.before.costs) ? changeShort(r.costs.total, r.before.costs) + " vs the period before" : "Stock and expenses"),
            profitStat(r.profit, "Profit", change && r.before.profit > 0 && r.profit >= 0 ? change + " vs the period before" : "Earned less costs")
        ]));
        // the money earned each month
        box.appendChild(trendChart({
            title: "Money earned each month",
            tipName: "Earned",
            extra: function (m) { return [["Costs", rwf(m.costs)], [m.profit < 0 ? "Loss" : "Profit", rwf(Math.abs(m.profit))]]; },
            months: trendFrom((r.months || []).map(function (m) { return { month: m.month, soFar: m.soFar, line: m.income, costs: m.costs, profit: m.profit }; }))
        }));
        box.appendChild(chartPair(
            barList("Money came from", incomeLines(r).map(function (l) { return { label: l[0], value: l[1] }; }), { empty: "No money earned yet." }),
            barList("Money went on", costBars(r), { empty: "No costs yet." })
        ));
        box.appendChild(barList("Money in each account", r.balances.accounts.map(function (a) { return { label: ACCOUNT_NAMES[a.account], value: a.balance }; }),
            { keepOrder: true, empty: r.openingSet ? "Nothing in the accounts." : "Set the starting balances (Money in)." }));
        box.appendChild(el("div", { className: "stats money-stats biz-stats is-two" }, [
            moneyStat(r.debts.owed, "Customers owe", r.debts.count ? plural(r.debts.customers, "customer", "customers") : "Nobody"),
            moneyStat(r.stockValue, "Stock in the store", "Now")
        ]));
        box = more; // every figure, behind "See all the figures"
        var rows = [[{ text: "Income", className: "is-strong" }, ""]]
            .concat(incomeLines(r).map(function (l) { return ["   " + l[0], num(l[1])]; }))
            .concat([[{ text: "= Total income", className: "is-strong" }, { text: num(r.income.total), className: "is-strong" }], [{ text: "Costs", className: "is-strong" }, ""]])
            .concat(costLines(r).map(function (l) { return ["   " + l[0], num(l[1])]; }))
            .concat([[{ text: "= Total costs", className: "is-strong" }, { text: num(r.costs.total), className: "is-strong" }]]);
        box.appendChild(dataTable("Profit and loss", [{ head: "Income and costs", left: true }, { head: "RWF" }], rows,
            [r.profit < 0 ? "= Loss" : "= Profit", signedMoney(r.profit).replace("RWF ", "")], "statement"));
        box.appendChild(note("Rooms and events count when paid, sales when made. Stock counts as a cost when used or sold."));

        var b = r.before;
        box.appendChild(dataTable("Compared with " + rangeText(b.from, b.to),
            [{ head: "Measure", left: true }, { head: "This period" }, { head: "Period before" }, { head: "Change" }], [
                ["Income", formatRwf(r.income.total), formatRwf(b.income), changeText(r.income.total, b.income)],
                ["Costs", formatRwf(r.costs.total), formatRwf(b.costs), changeText(r.costs.total, b.costs)],
                [r.profit < 0 ? "Loss" : "Profit", signedMoney(r.profit), signedMoney(b.profit), b.profit > 0 && r.profit >= 0 ? changeText(r.profit, b.profit) : "—"],
                ["Money in", formatRwf(r.moneyIn.total), formatRwf(b.moneyIn), changeText(r.moneyIn.total, b.moneyIn)],
                ["Money out", formatRwf(r.moneyOut.total), formatRwf(b.moneyOut), changeText(r.moneyOut.total, b.moneyOut)]
            ], null, "compare stack"));

        var cats = Object.keys(r.expensesByCategory).sort(function (x, y) { return r.expensesByCategory[y] - r.expensesByCategory[x]; });
        if (cats.length) {
            box.appendChild(dataTable("Expenses", [{ head: "What for", left: true }, { head: "Money" }],
                cats.map(function (c) { return [c, formatRwf(r.expensesByCategory[c])]; }), ["Total", formatRwf(r.costs.expenses)], "stack"));
        }

        box.appendChild(dataTable("Money in and out", [{ head: "Account", left: true }, { head: "In" }, { head: "Out" }, { head: "Difference" }],
            ACCOUNT_LIST.map(function (a) {
                return [ACCOUNT_NAMES[a], formatRwf(r.moneyIn.byAccount[a]), formatRwf(r.moneyOut.byAccount[a]), signedMoney(r.moneyIn.byAccount[a] - r.moneyOut.byAccount[a])];
            }), ["Total", formatRwf(r.moneyIn.total), formatRwf(r.moneyOut.total), signedMoney(r.moneyIn.total - r.moneyOut.total)], "stack"));
        box.appendChild(note("Money out: expenses " + formatRwf(r.moneyOut.expenses) + ", purchases " + formatRwf(r.moneyOut.purchases) + "."));

        var bal = r.balances;
        box.appendChild(dataTable("Balances on " + longDay(r.to), [{ head: "Account", left: true }, { head: bal.since ? "Start (" + longDay(bal.since) + ")" : "Start" }, { head: "In" }, { head: "Out" }, { head: "Balance" }],
            bal.accounts.map(function (a) { return [ACCOUNT_NAMES[a.account], formatRwf(a.start), formatRwf(a.moneyIn), formatRwf(a.moneyOut), { text: signedMoney(a.balance), className: a.balance < 0 ? "is-strong" : null }]; }),
            ["All accounts", formatRwf(sumOf(bal.accounts, "start")), formatRwf(sumOf(bal.accounts, "moneyIn")), formatRwf(sumOf(bal.accounts, "moneyOut")), signedMoney(bal.total)], "stack"));
        if (!r.openingSet) box.appendChild(note("No starting balances yet: set them under Money in."));
    }

    function sumOf(list, key) {
        return list.reduce(function (t, x) { return t + (x[key] || 0); }, 0);
    }

    function buildBizPrint() {
        var r = biz.report;
        var old = $("printReport");
        if (old) old.remove();
        if (!r) return null;
        var copy = el("div", {}, [$("bizReport").cloneNode(true), $("bizMore").cloneNode(true)]);
        openAllFigures(copy);
        copy.querySelectorAll("[id]").forEach(function (n) { n.removeAttribute("id"); });
        copy.querySelectorAll("[tabindex]").forEach(function (n) { n.removeAttribute("tabindex"); });
        copy.className = "pr-body";
        var head = el("header", { className: "pr-head" }, [
            el("div", { className: "pr-logo" }, [el("img", { src: "images/logo/zebra-domus-logo-white.png", alt: "Zebra Domus Inn" })]),
            el("div", { className: "pr-title" }, [el("h1", { text: "Business report" }), el("p", { text: "Zebra Domus Inn · Huye, Rwanda" })]),
            el("dl", { className: "pr-meta" }, [
                el("dt", { text: "Period" }), el("dd", { text: rangeText(r.from, r.to) }),
                el("dt", { text: "Printed by" }), el("dd", { text: user.name + " (" + (ROLE_NAMES[user.role] || user.role) + ")" }),
                el("dt", { text: "Printed on" }), el("dd", { text: printedOn() })
            ])
        ]);
        var sign = el("footer", { className: "pr-sign" }, [signBox("Prepared by"), signBox("Checked and approved by")]);
        var page = el("div", { id: "printReport", className: "is-business" }, [head, copy, sign]);
        document.body.appendChild(page);
        return page;
    }

    /* Excel: profit and loss (with formulas), money and balances, expenses */
    function bizExcel(r) {
        var H = function (t) { return { v: t, s: "head" }; };
        var M = function (n) { return { v: Math.round(n || 0), s: "money" }; };
        var footer = "Zebra Domus Inn · Business report · " + rangeText(r.from, r.to);
        var p = [
            [{ v: "Zebra Domus Inn · Profit and loss", s: "title" }],
            [{ v: rangeText(r.from, r.to), s: "subtitle" }],
            [],
            [H("Income"), H("RWF")]
        ];
        var incFirst = p.length + 1;
        incomeLines(r).forEach(function (l) { p.push([l[0], M(l[1])]); });
        var incLast = p.length;
        p.push([{ v: "Total income", s: "total" }, { v: r.income.total, s: "moneyTotal", f: "SUM(B" + incFirst + ":B" + incLast + ")" }]);
        var incRow = p.length;
        p.push([]);
        p.push([H("Costs"), H("RWF")]);
        var costFirst = p.length + 1;
        costLines(r).forEach(function (l) { p.push([l[0], M(l[1])]); });
        var costLast = p.length;
        p.push([{ v: "Total costs", s: "total" }, { v: r.costs.total, s: "moneyTotal", f: "SUM(B" + costFirst + ":B" + costLast + ")" }]);
        var costRow = p.length;
        p.push([]);
        p.push([{ v: r.profit < 0 ? "Loss" : "Profit", s: "total" }, { v: r.profit, s: "moneyTotal", f: "B" + incRow + "-B" + costRow }]);
        p.push([]);
        p.push([{ v: "Rooms and events count when paid; sales when made (on credit too). Purchases are not a cost until the stock is used or sold.", s: "note" }]);

        var m = [[{ v: "Money in and out, by account", s: "title" }], [{ v: rangeText(r.from, r.to), s: "subtitle" }], [], [H("Account"), H("Money in"), H("Money out"), H("Difference")]];
        var mFirst = m.length + 1;
        ACCOUNT_LIST.forEach(function (a) {
            var row = m.length + 1;
            m.push([ACCOUNT_NAMES[a], M(r.moneyIn.byAccount[a]), M(r.moneyOut.byAccount[a]), { v: r.moneyIn.byAccount[a] - r.moneyOut.byAccount[a], s: "money", f: "B" + row + "-C" + row }]);
        });
        var mLast = m.length;
        m.push([{ v: "Total", s: "total" }].concat(["B", "C", "D"].map(function (c, i) {
            var v = [r.moneyIn.total, r.moneyOut.total, r.moneyIn.total - r.moneyOut.total][i];
            return { v: v, s: "moneyTotal", f: "SUM(" + c + mFirst + ":" + c + mLast + ")" };
        })));
        m.push([]);
        m.push([{ v: "Balances at the end of " + longDay(r.to), s: "subtitle" }]);
        m.push([H("Account"), H("Start"), H("Money in"), H("Money out"), H("Balance")]);
        var bFirst = m.length + 1;
        r.balances.accounts.forEach(function (a) {
            var row = m.length + 1;
            m.push([ACCOUNT_NAMES[a.account], M(a.start), M(a.moneyIn), M(a.moneyOut), { v: a.balance, s: "money", f: "B" + row + "+C" + row + "-D" + row }]);
        });
        var bLast = m.length;
        m.push([{ v: "All accounts", s: "total" }].concat(["B", "C", "D", "E"].map(function (c, i) {
            var v = [sumOf(r.balances.accounts, "start"), sumOf(r.balances.accounts, "moneyIn"), sumOf(r.balances.accounts, "moneyOut"), r.balances.total][i];
            return { v: v, s: "moneyTotal", f: "SUM(" + c + bFirst + ":" + c + bLast + ")" };
        })));
        m.push([]);
        m.push(["Customers owe", M(r.debts.owed)]);
        m.push(["Stock in the store", M(r.stockValue)]);

        var x = [[{ v: "Expenses by what they were for", s: "title" }], [{ v: rangeText(r.from, r.to), s: "subtitle" }], [], [H("What for"), H("RWF")]];
        var cats = Object.keys(r.expensesByCategory);
        var xFirst = x.length + 1;
        cats.forEach(function (c) { x.push([c, M(r.expensesByCategory[c])]); });
        if (cats.length) x.push([{ v: "Total", s: "total" }, { v: r.costs.expenses, s: "moneyTotal", f: "SUM(B" + xFirst + ":B" + (x.length) + ")" }]);
        else x.push([{ v: "No expenses in this period.", s: "note" }]);

        return [
            { name: "Profit and loss", cols: [48, 18], rows: p, footer: footer },
            { name: "Money and balances", cols: [22, 16, 16, 16, 16], rows: m, footer: footer },
            { name: "Expenses", cols: [32, 18], rows: x, footer: footer }
        ];
    }

    /* ---------- Units ---------- */

    var UNIT_GROUPS_DEFAULT = [
        { group: "Weight", units: ["kg", "g"] },
        { group: "Volume", units: ["litres", "ml"] },
        { group: "Counted", units: ["pieces", "bottles", "cans", "rolls", "bars", "packs", "boxes", "bags", "sachets", "trays", "kits", "sets", "pairs", "bundles"] }
    ];

    var LOSS_REASONS_DEFAULT = {
        expired: "Expired",
        damaged: "Damaged or broken",
        spoiled: "Spoiled or gone bad",
        lost: "Lost or missing",
        other: "Other"
    };

    function unitGroups() {
        return stock.units && stock.units.length ? stock.units : UNIT_GROUPS_DEFAULT;
    }

    function lossReasons() {
        return stock.lossReasons || LOSS_REASONS_DEFAULT;
    }

    // counted things (bottles, rolls…) are whole numbers; kg and litres can have decimals
    function isWholeUnit(unit) {
        var counted = unitGroups().filter(function (g) { return g.group === "Counted"; })[0];
        return Boolean(counted && counted.units.indexOf(String(unit || "").trim().toLowerCase()) >= 0);
    }

    // "2,5" and "2.5" both mean two and a half
    function readNumber(value) {
        var textValue = String(value === undefined || value === null ? "" : value).trim().replace(",", ".");
        if (!/^\d*\.?\d+$/.test(textValue)) return NaN;
        return Number(textValue);
    }

    // "2.5 kg", "4 rolls", "1 roll"
    function amountText(value, unit) {
        return qty(value) + " " + (Number(value) === 1 ? oneUnit(unit) : unit);
    }

    // "for one box", "for one litre", "for one kg", "1 person"
    function oneUnit(unit) {
        var u = String(unit || "");
        if (u === "people") return "person";
        if (/(x|ch|sh)es$/.test(u)) return u.slice(0, -2);
        return u.replace(/s$/, "");
    }

    /* ---------- Big forms: a full screen on phones, a large window on computers ---------- */

    var sheet = null;

    /* options: { kicker, title, sub, fields: [nodes], submitText, wide, onSubmit(ctx) }
       onSubmit returns true to stay open (e.g. something to fix), or throws an error to show. */
    function openSheet(options) {
        closeSheet();

        var opener = document.activeElement;
        var message = el("p", { className: "sheet-message", role: "status", "aria-live": "polite" });
        var submit = el("button", { type: "submit", className: "btn btn-primary sheet-submit", text: options.submitText || "Save" });
        var cancel = el("button", { type: "button", className: "btn btn-ghost sheet-cancel", text: "Cancel" });
        var close = el("button", { type: "button", className: "sheet-close", "aria-label": "Close" }, [el("span", { "aria-hidden": "true", text: "×" })]);

        var form = el("form", { className: "sheet-form", novalidate: true }, [
            el("header", { className: "sheet-head" }, [
                el("div", { className: "sheet-heading" }, [
                    options.kicker ? el("p", { className: "sheet-kicker", text: options.kicker }) : null,
                    el("h2", { className: "sheet-title", id: "sheetTitle", text: options.title }),
                    options.sub ? el("p", { className: "sheet-sub", text: options.sub }) : null
                ]),
                close
            ]),
            el("div", { className: "sheet-body" }, options.fields),
            el("footer", { className: "sheet-foot" }, [
                message,
                el("div", { className: "sheet-buttons" }, [cancel, submit])
            ])
        ]);

        var dialog = el("div", {
            className: "sheet" + (options.wide ? " is-wide" : ""),
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": "sheetTitle"
        }, [form]);
        var backdrop = el("div", { className: "sheet-backdrop" }, [dialog]);
        var current = { backdrop: backdrop, form: form, opener: opener, submit: submit, message: message, label: submit.textContent };

        var ctx = {
            message: message,
            setSubmitText: function (textValue) {
                current.label = textValue;
                if (!submit.disabled) submit.textContent = textValue;
            },
            // show what to fix, put the cursor there, and stay open
            problem: function (textValue, field) {
                message.textContent = textValue;
                if (field && field.focus) field.focus();
                return true;
            }
        };

        close.addEventListener("click", closeSheet);
        cancel.addEventListener("click", closeSheet);

        form.addEventListener("submit", async function (event) {
            event.preventDefault();
            if (submit.disabled) return;

            message.textContent = "";
            submit.disabled = true;
            submit.textContent = "Saving…";

            try {
                var stay = await options.onSubmit(ctx);
                if (stay !== true) closeSheet();
            } catch (error) {
                message.textContent = error && error.status === 401 ? "" : (error && error.message) || "Something went wrong. Please try again.";
            } finally {
                if (sheet === current) {
                    submit.disabled = false;
                    submit.textContent = current.label;
                }
            }
        });

        // Escape closes; Tab stays inside the form
        backdrop.addEventListener("keydown", function (event) {
            if (event.key === "Escape") {
                event.preventDefault();
                closeSheet();
                return;
            }
            if (event.key !== "Tab") return;

            var focusable = Array.prototype.filter.call(
                form.querySelectorAll("button, input, select, textarea, a[href]"),
                function (node) {
                    return !node.disabled && node.offsetParent !== null && !(node.type === "radio" && !node.checked && form.querySelector('input[name="' + node.name + '"]:checked'));
                }
            );
            if (!focusable.length) return;

            var first = focusable[0];
            var last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });

        $("toast").classList.remove("is-visible"); // an old message would cover the buttons
        document.body.appendChild(backdrop);
        document.documentElement.classList.add("sheet-open");
        $("app").inert = true;
        sheet = current;

        var start = form.querySelector("[data-autofocus]") || form.querySelector(".sheet-body input, .sheet-body select, .sheet-body textarea");
        if (start) {
            start.focus({ preventScroll: true });
            if (start.select && start.getAttribute("data-autofocus") === "select") start.select();
        }

        return current;
    }

    function closeSheet() {
        if (!sheet) return;

        var closing = sheet;
        sheet = null;
        closing.backdrop.remove();
        document.documentElement.classList.remove("sheet-open");
        $("app").inert = false;

        var back = closing.opener && document.contains(closing.opener) ? closing.opener : sameOnNewCard(closing.opener);
        if (back && back.focus) back.focus({ preventScroll: true });
    }

    // The list behind may have been drawn again after saving:
    // find the same button on the same card, or else the card itself.
    function sameOnNewCard(opener) {
        var old = opener && opener.closest ? opener.closest("[data-key]") : null;
        if (!old) return null;

        var fresh = document.querySelector('[data-key="' + old.getAttribute("data-key") + '"]');
        if (!fresh) return null;

        var label = opener.textContent;
        var match = Array.prototype.filter.call(fresh.querySelectorAll("button"), function (b) {
            return b.textContent === label && !b.disabled;
        })[0];
        if (match) return match;

        fresh.setAttribute("tabindex", "-1");
        return fresh;
    }

    function sheetIsOpen() {
        return Boolean(sheet);
    }

    /* A labelled block in a big form */
    function sheetField(labelFor, labelText, children, help) {
        var node = el("div", { className: "sheet-field" }, [
            labelFor ? el("label", { for: labelFor, text: labelText }) : el("p", { className: "sheet-label", text: labelText })
        ].concat(children, help ? [el("p", { className: "help", id: labelFor ? labelFor + "-help" : null, text: help })] : []));

        // the help is read out with the field
        var target = help && labelFor ? node.querySelector("#" + labelFor) : null;
        if (target) {
            var described = target.getAttribute("aria-describedby");
            target.setAttribute("aria-describedby", (described ? described + " " : "") + labelFor + "-help");
        }
        return node;
    }

    /* A big number box with − and + and the unit beside it */
    function bigNumber(id, options) {
        var unitName = options.unit || "";
        var whole = isWholeUnit(unitName);
        var min = options.min === undefined ? 0 : options.min;
        var input = el("input", {
            id: id,
            type: "text",
            inputmode: whole ? "numeric" : "decimal",
            autocomplete: "off",
            className: "big-number-input",
            "aria-describedby": id + "-unit"
        });
        if (options.value !== undefined && options.value !== null) input.value = qty(options.value).replace(/,/g, "");
        if (options.autofocus) input.setAttribute("data-autofocus", "select");

        function step(by) {
            var current = readNumber(input.value);
            var next = (isNaN(current) ? 0 : current) + by;
            if (next < min) next = min;
            if (options.max !== undefined && next > options.max) next = options.max;
            input.value = String(Math.round(next * 100) / 100);
            input.dispatchEvent(new Event("input", { bubbles: true }));
        }

        var node = el("div", { className: "big-number" }, [
            el("button", { type: "button", className: "big-step", "aria-label": "One less", text: "−", onclick: function () { step(-1); } }),
            el("div", { className: "big-number-box" }, [
                input,
                el("span", { className: "big-number-unit", id: id + "-unit" })
            ]),
            el("button", { type: "button", className: "big-step", "aria-label": "One more", text: "+", onclick: function () { step(1); } })
        ]);

        // "1 roll", "2 rolls"
        function showUnit() {
            node.querySelector(".big-number-unit").textContent = readNumber(input.value) === 1 ? oneUnit(unitName) : unitName;
        }

        input.addEventListener("input", showUnit);
        showUnit();

        var control = {
            node: node,
            input: input,
            whole: whole,
            value: function () {
                return readNumber(input.value);
            },
            setUnit: function (unit) {
                unitName = unit || "";
                control.whole = isWholeUnit(unitName);
                input.setAttribute("inputmode", control.whole ? "numeric" : "decimal");
                showUnit();
            }
        };
        return control;
    }

    /* Big tappable choices (one of them), e.g. the department or the reason */
    var chipCount = 0;

    function choiceChips(legend, choices, chosen) {
        chipCount += 1;
        var name = "choice-" + chipCount;
        var row = el("div", { className: "chips-row" });

        choices.forEach(function (choice, index) {
            var id = name + "-" + index;
            var input = el("input", { type: "radio", name: name, id: id, value: choice.value });
            if (choice.value === chosen) input.checked = true;
            row.appendChild(el("label", { className: "chip-choice", for: id }, [input, el("span", { text: choice.label })]));
        });

        var node = el("fieldset", { className: "sheet-field chip-field" }, [el("legend", { text: legend }), row]);

        return {
            node: node,
            value: function () {
                var picked = node.querySelector("input:checked");
                return picked ? picked.value : "";
            },
            focus: function () {
                var first = node.querySelector("input:checked") || node.querySelector("input");
                if (first) first.focus();
            },
            onChange: function (fn) {
                node.addEventListener("change", fn);
            }
        };
    }

    /* ---------- Item figures and cards ---------- */

    /* In stock (everything received since the item was added), used, and remaining now */
    function figureUnit(value, unit) {
        return " " + (Number(value) === 1 ? oneUnit(unit) : unit);
    }

    function stockFigures(item) {
        return el("dl", { className: "stock-figures" }, [
            el("div", {}, [
                el("dt", { text: "In stock" }),
                el("dd", {}, [el("span", { className: "figure", text: qty(item.received) }), el("span", { className: "unit", text: figureUnit(item.received, item.unit) })])
            ]),
            el("div", {}, [
                el("dt", { text: "Used" }),
                el("dd", {}, [el("span", { className: "figure", text: qty(item.used) }), el("span", { className: "unit", text: figureUnit(item.used, item.unit) })])
            ]),
            el("div", { className: "is-remaining" + (stock.changed[item._id] ? " is-updated" : "") }, [
                el("dt", { text: "Remaining" }),
                el("dd", {}, [el("span", { className: "figure", text: qty(item.quantity) }), el("span", { className: "unit", text: figureUnit(item.quantity, item.unit) })])
            ])
        ]);
    }

    function stockCard(item) {
        var info = STOCK_STATUS[item.status] || STOCK_STATUS.ok;
        var actions = el("div", { className: "booking-actions" });
        var waiting = item.waitingCount;

        var meta = item.category + (item.lowStockAt > 0 ? " · warn at " + amountText(item.lowStockAt, item.unit) : "");

        var card = el("article", { className: "stock-card is-" + item.status + (item.active ? "" : " is-archived"), "data-key": "item-" + item._id }, [
            el("div", { className: "stock-top" }, [
                el("div", { className: "stock-title" }, [
                    el("h3", { className: "stock-name", text: item.name }),
                    el("p", { className: "stock-meta", text: meta })
                ]),
                item.active
                    ? el("span", { className: info.className, text: info.text })
                    : el("span", { className: "pill pill-closed", text: "Archived" })
            ]),
            stockFigures(item),
            item.lost
                ? el("p", { className: "stock-lost", text: "Expired or damaged: " + amountText(item.lost, item.unit) })
                : null,
            item.corrections
                ? el("p", { className: "stock-meta", text: "Corrections after counting: " + signed(item.corrections) + figureUnit(Math.abs(item.corrections), item.unit) })
                : null,
            waiting
                ? el("p", {
                    className: "count-waiting",
                    text: "Count waiting for the owner: " + amountText(waiting.counted, item.unit) + " (" + signed(waiting.change) + "), by " + waiting.countedByName
                })
                : null,
            item.unitCost !== undefined && item.unitCost > 0
                ? el("p", { className: "stock-meta", text: formatRwf(item.unitCost) + " for one " + oneUnit(item.unit) + " · " + formatRwf(item.value) + " in store" })
                : null,
            item.notes ? el("p", { className: "stock-notes", text: item.notes }) : null,
            actions
        ]);

        if (item.active) {
            if (can("purchases.record") || can("purchases.receive")) {
                actions.appendChild(button("+ Add stock", item.status === "ok" ? "btn-ghost" : "btn-primary", function () { addStock([item]); }));
            }
            if (can("stock.issue")) actions.appendChild(button("− Issue", "btn-ghost", function () { openMove(item, "out"); }));
            if (can("stock.count")) actions.appendChild(button("Count", "btn-ghost", function () { openMove(item, "count"); }));
            if (can("stock.writeoff")) actions.appendChild(button("Expired / damaged", "btn-ghost", function () { openMove(item, "loss"); }));
        }

        if (can("stock.items")) {
            actions.appendChild(button("Edit", "btn-ghost", function () { openItemForm(item); }));
        }

        actions.hidden = !actions.children.length;
        return card;
    }

    /* Issue, count, or write off (expired, damaged…) one item, in a big form */
    function openMove(item, type) {
        var id = "move-" + item._id;
        var number = bigNumber(id + "-qty", {
            unit: item.unit,
            value: type === "count" ? item.quantity : null,
            max: type === "count" ? undefined : item.quantity,
            autofocus: true
        });

        var fields = [];
        var dept = null;
        var reason = null;
        var preview = el("p", { className: "sheet-preview", "aria-live": "polite" });

        if (type === "out") {
            fields.push(sheetField(id + "-qty", "How many " + item.unit + " to issue?", [number.node]));
            dept = choiceChips("Which department?", stock.departments.map(function (d) {
                return { value: d, label: d };
            }), "");
            fields.push(dept.node);
        } else if (type === "loss") {
            fields.push(sheetField(id + "-qty", "How many " + item.unit + "?", [number.node]));
            var reasons = lossReasons();
            reason = choiceChips("Why?", Object.keys(reasons).map(function (key) {
                return { value: key, label: reasons[key] };
            }), "");
            fields.push(reason.node);
        } else {
            fields.push(sheetField(id + "-qty", "How many " + item.unit + " are there now?", [number.node],
                can("stock.approve") ? "" : "If it differs from the record, the owner approves it before the stock changes."));
        }

        fields.push(preview);

        var hint = type === "out" ? "What for? For example: rooms 1–3" : type === "loss" ? "What happened? For example: past its date" : "For example: monthly count";
        var note = el("input", { id: id + "-note", type: "text", maxlength: "200", placeholder: hint, autocomplete: "off" });
        var day = el("input", { id: id + "-day", type: "date", max: kigaliToday(), value: kigaliToday() });

        fields.push(el("div", { className: "sheet-pair" }, [
            sheetField(id + "-note", type === "loss" ? "Note" : "Note (optional)", [note]),
            sheetField(id + "-day", "Day", [day])
        ]));

        var verb = type === "out" ? "Issue" : type === "loss" ? "Write off" : "Save count";
        var ctxRef = null;

        function update() {
            var n = number.value();
            if (type === "count") {
                if (isNaN(n)) preview.textContent = "The record says " + amountText(item.quantity, item.unit) + ".";
                else if (n === item.quantity) preview.textContent = "Same as the record.";
                else preview.textContent = "Difference: " + signed(n - item.quantity) + " " + item.unit + " compared with the record (" + qty(item.quantity) + ").";
                return;
            }
            if (isNaN(n) || n <= 0) {
                preview.textContent = amountText(item.quantity, item.unit) + " in stock now.";
                if (ctxRef) ctxRef.setSubmitText(verb);
                return;
            }
            preview.textContent = n > item.quantity
                ? "Only " + amountText(item.quantity, item.unit) + " in stock."
                : "After this: " + amountText(Math.round((item.quantity - n) * 100) / 100, item.unit) + " left.";
            if (ctxRef) ctxRef.setSubmitText(verb + " " + amountText(n, item.unit));
        }

        number.input.addEventListener("input", update);

        var opened = openSheet({
            kicker: type === "out" ? "Issue" : type === "loss" ? "Expired or damaged" : "Count",
            title: item.name,
            sub: amountText(item.quantity, item.unit) + " in stock",
            fields: fields,
            submitText: verb,
            onSubmit: async function (ctx) {
                var n = number.value();

                if (isNaN(n) || n < 0 || (type !== "count" && n === 0)) {
                    return ctx.problem(type === "count" ? "Enter how many there are now." : "Enter how many.", number.input);
                }
                if (number.whole && !Number.isInteger(n)) {
                    return ctx.problem(item.name + " is counted in " + item.unit + ": please use a whole number.", number.input);
                }
                if (type !== "count" && n > item.quantity) {
                    return ctx.problem("Only " + amountText(item.quantity, item.unit) + " in stock. If that's wrong, count it.", number.input);
                }
                if (dept && !dept.value()) return ctx.problem("Choose the department.", { focus: dept.focus });
                if (reason && !reason.value()) return ctx.problem("Choose why.", { focus: reason.focus });
                if (reason && reason.value() === "other" && !note.value.trim()) {
                    return ctx.problem("Please say what happened in the note.", note);
                }

                var body = { type: type, quantity: n, note: note.value.trim(), day: day.value };
                if (dept) body.department = dept.value();
                if (reason) body.reason = reason.value();

                var data = await api("POST", "/admin/stock/items/" + item._id + "/movements", body);
                var updated = data.item;
                var done;

                if (data.waiting) {
                    done = "Count saved: " + amountText(n, item.unit) + ". It waits for the owner's approval.";
                } else if (type === "out") {
                    done = "Issued " + amountText(n, item.unit) + " of " + item.name + " to " + body.department + ". " + amountText(updated.quantity, item.unit) + " left.";
                } else if (type === "loss") {
                    done = "Written off " + amountText(n, item.unit) + " of " + item.name + " (" + lossReasons()[body.reason].toLowerCase() + "). " +
                        amountText(updated.quantity, item.unit) + " left.";
                } else {
                    var diff = data.movement.change;
                    done = item.name + " counted: " + amountText(updated.quantity, item.unit) +
                        (diff === 0 ? ", same as the record." : " (" + signed(diff) + " compared with the record).");
                }

                replaceItem(updated);
                renderStockList();
                toast(done);
                refreshStockSummary();
            }
        });

        ctxRef = {
            setSubmitText: function (textValue) {
                opened.label = textValue;
                if (!opened.submit.disabled) opened.submit.textContent = textValue;
            }
        };
        update();
    }

    /* A select of units, grouped: weight, volume, counted */
    function unitSelect(id, chosen) {
        var select = el("select", { id: id });
        var known = false;

        unitGroups().forEach(function (group) {
            var optgroup = el("optgroup", { label: group.group });
            group.units.forEach(function (unit) {
                if (unit === chosen) known = true;
                optgroup.appendChild(el("option", { value: unit, text: unit }));
            });
            select.appendChild(optgroup);
        });

        // an item made before the list existed keeps its own unit
        if (chosen && !known) select.insertBefore(el("option", { value: chosen, text: chosen }), select.firstChild);
        select.value = chosen || "pieces";
        return select;
    }

    /* The categories as tiles with a picture, two or four in a row */
    var CATEGORY_ICONS = {
        "Toiletries": "toiletries",
        "Bed linen & towels": "linen",
        "Drinks": "drinks",
        "Food & kitchen": "food",
        "Cleaning": "cleaning",
        "Maintenance": "maintenance",
        "Office": "office"
    };

    function categoryTiles(chosen) {
        var list = stock.categories.slice();
        if (chosen && list.indexOf(chosen) < 0) list.push(chosen); // an old category stays choosable

        var grid = el("div", { className: "cat-grid" });
        list.forEach(function (c, index) {
            var input = el("input", { type: "radio", name: "itemCategory", id: "itemCategory-" + index, value: c });
            if (c === chosen) input.checked = true;
            grid.appendChild(el("label", { className: "cat-tile", for: input.id }, [
                input,
                el("span", { className: "cat-tile-box" }, [
                    el("span", { className: "cat-tile-icon" }, [icon(CATEGORY_ICONS[c] || "other", 22)]),
                    el("span", { className: "cat-tile-name", text: c })
                ])
            ]));
        });

        var node = el("fieldset", { className: "sheet-field cat-field" }, [el("legend", { text: "Category" }), grid]);
        return {
            node: node,
            value: function () {
                var picked = node.querySelector("input:checked");
                return picked ? picked.value : "";
            }
        };
    }

    /* Add or change an item, in a big form */
    function openItemForm(item) {
        var editing = Boolean(item);

        var name = el("input", { id: "itemName", type: "text", maxlength: "80", required: true, autocomplete: "off", placeholder: "For example: hand soap" });
        var category = categoryTiles(editing ? item.category : stock.category || "Toiletries");

        var unit = unitSelect("itemUnit", editing ? item.unit : "pieces");
        var start = el("input", { id: "itemStart", type: "text", inputmode: "decimal", value: "0", autocomplete: "off" });
        var low = el("input", { id: "itemLow", type: "text", inputmode: "decimal", value: "0", autocomplete: "off" });
        var cost = el("input", { id: "itemCost", type: "text", inputmode: "numeric", value: "0", autocomplete: "off" });
        var salePrice = el("input", { id: "itemSalePrice", type: "text", inputmode: "numeric", value: "", autocomplete: "off", placeholder: "Not sold" });
        var notes = el("input", { id: "itemNotes", type: "text", maxlength: "300", autocomplete: "off" });

        var startUnit = el("span", { className: "input-unit" });
        var lowUnit = el("span", { className: "input-unit" });
        var costUnit = el("span", { className: "input-unit" });

        var showPrice = can("stock.prices");
        var showStart = !editing && can("stock.approve"); // stock without a purchase is the owner's call

        var unitField = sheetField("itemUnit", "Counted in", [unit], " ");
        var unitHelp = unitField.querySelector(".help");

        // the units follow "Counted in", and the line under it says what the numbers can be
        function showUnits() {
            startUnit.textContent = unit.value;
            lowUnit.textContent = unit.value;
            costUnit.textContent = "RWF for one " + oneUnit(unit.value);
            unitHelp.textContent = isWholeUnit(unit.value)
                ? "Whole numbers only, like 3 " + unit.value + "."
                : "Can have decimals, like 2.5 " + unit.value + ".";
        }

        if (editing) {
            name.value = item.name;
            low.value = qty(item.lowStockAt).replace(/,/g, "");
            cost.value = String(item.unitCost || 0);
            salePrice.value = item.salePrice === null || item.salePrice === undefined ? "" : String(item.salePrice);
            notes.value = item.notes || "";
        }

        unit.addEventListener("change", showUnits);
        showUnits();
        name.setAttribute("data-autofocus", "true");

        // counting and price sit together in one box, two fields in a row on a computer
        var amounts = [unitField];
        if (showStart) {
            amounts.push(sheetField("itemStart", "How many you have now", [el("div", { className: "input-with-unit" }, [start, startUnit])]));
        }
        amounts.push(sheetField("itemLow", "Warn me when there are", [el("div", { className: "input-with-unit" }, [low, lowUnit])], "…or fewer left. 0 = never warn."));
        if (showPrice) amounts.push(sheetField("itemCost", "Price", [el("div", { className: "input-with-unit" }, [cost, costUnit])]));
        if (showPrice) {
            amounts.push(sheetField("itemSalePrice", "Selling price (optional)", [el("div", { className: "input-with-unit" }, [salePrice, el("span", { className: "input-unit", text: "RWF" })])],
                "For things sold to guests, like drinks. Leave empty if it isn't sold."));
        }

        var group = el("section", { className: "sheet-group", "aria-labelledby": "itemAmountsTitle" }, [
            el("h3", { className: "sheet-group-title", id: "itemAmountsTitle", text: showPrice ? "Counting and price" : "Counting" })
        ]);
        for (var a = 0; a < amounts.length; a += 2) {
            group.appendChild(el("div", { className: "sheet-pair" }, amounts.slice(a, a + 2)));
        }

        var fields = [
            sheetField("itemName", "Name", [name]),
            category.node,
            group,
            sheetField("itemNotes", "Notes (optional)", [notes])
        ];

        if (!editing && !showStart) {
            fields.push(el("p", { className: "help", text: "New items start at 0. Stock comes in when the owner's purchase is checked in, or count it and the owner approves the number." }));
        }

        // archive / bring back / delete, for an item that already exists
        if (editing) {
            var more = el("div", { className: "sheet-more" });

            var archive = button(item.active ? "Archive item" : "Bring back", "btn-ghost", async function () {
                archive.disabled = true;
                try {
                    await api("PATCH", "/admin/stock/items/" + item._id, { active: !item.active });
                    closeSheet();
                    toast(item.active ? item.name + " archived. It stays in old reports." : item.name + " is back in the stock list.");
                    load("stock", true);
                } catch (error) {
                    archive.disabled = false;
                    if (error.status !== 401) toast(error.message, true);
                }
            });
            more.appendChild(archive);

            if (can("stock.delete")) {
                var del = button("Delete item", "btn-ghost btn-danger", function () {
                    var history = item.changes
                        ? " Its history (" + plural(item.changes, "change", "changes") + ") is deleted too, and it disappears from reports. To keep the history, archive it instead."
                        : "";
                    var box = el("div", { className: "stock-delete-confirm" }, [
                        el("p", { className: "confirm-text", text: "Delete " + item.name + " for good?" + history })
                    ]);
                    var keep = button("Keep it", "btn-ghost", function () {
                        box.remove();
                        more.hidden = false;
                    });
                    box.appendChild(button("Yes, delete", "btn-primary", async function () {
                        this.disabled = true;
                        try {
                            await api("DELETE", "/admin/stock/items/" + item._id);
                            closeSheet();
                            toast(item.name + " deleted.");
                            load("stock", true);
                        } catch (error) {
                            if (error.status !== 401) toast(error.message, true);
                            box.remove();
                            more.hidden = false;
                        }
                    }));
                    box.appendChild(keep);
                    more.hidden = true;
                    more.parentNode.appendChild(box);
                    keep.focus();
                });
                more.appendChild(del);
            }

            fields.push(more);
        }

        openSheet({
            kicker: editing ? "Change item" : "Add an item",
            title: editing ? item.name : "New stock item",
            fields: fields,
            submitText: editing ? "Save changes" : "Add item",
            onSubmit: async function (ctx) {
                if (!name.value.trim()) return ctx.problem("Please enter the item's name.", name);

                var lowNumber = low.value.trim() === "" ? 0 : readNumber(low.value);
                if (isNaN(lowNumber)) return ctx.problem("\"Warn me when there are\" must be a number.", low);

                var body = {
                    name: name.value.trim(),
                    category: category.value(),
                    unit: unit.value,
                    lowStockAt: lowNumber,
                    notes: notes.value.trim()
                };

                if (showPrice) {
                    var price = cost.value.trim() === "" ? 0 : readNumber(cost.value);
                    if (isNaN(price) || !Number.isInteger(price)) return ctx.problem("The price is a whole number of RWF.", cost);
                    body.unitCost = price;
                    var selling = salePrice.value.trim() === "" ? "" : readNumber(salePrice.value);
                    if (selling !== "" && (isNaN(selling) || !Number.isInteger(selling) || selling < 1)) return ctx.problem("The selling price is a whole number of RWF (or leave it empty).", salePrice);
                    body.salePrice = selling;
                }

                if (showStart) {
                    var startNumber = start.value.trim() === "" ? 0 : readNumber(start.value);
                    if (isNaN(startNumber)) return ctx.problem("\"How many you have now\" must be a number.", start);
                    if (isWholeUnit(unit.value) && !Number.isInteger(startNumber)) {
                        return ctx.problem("Things counted in " + unit.value + " are whole numbers.", start);
                    }
                    body.quantity = startNumber;
                }

                if (editing) await api("PATCH", "/admin/stock/items/" + item._id, body);
                else await api("POST", "/admin/stock/items", body);

                toast(editing ? body.name + " saved." : body.name + " added.");
                await load("stock", true);
            }
        });
    }

    $("addItemButton").addEventListener("click", function () {
        openItemForm(null);
    });

    /* ----- Lines of items, used by requests and purchases ----- */

    // a select of items grouped by category; `left` shows how many are in stock
    function itemSelect(id, items, chosen, left) {
        var select = el("select", { id: id, required: true });
        select.appendChild(el("option", { value: "", text: "Choose an item…" }));
        var group = null;
        var lastCategory = "";

        items.forEach(function (item) {
            if (item.category !== lastCategory) {
                lastCategory = item.category;
                group = el("optgroup", { label: item.category });
                select.appendChild(group);
            }
            group.appendChild(el("option", {
                value: item._id,
                text: item.name + (left ? " (" + qty(item.quantity) + " " + item.unit + " left)" : "")
            }));
        });

        select.value = chosen || "";
        return select;
    }

    /* ----- Requests ----- */

    var REQUEST_BADGE = {
        waiting: { text: "Waiting", className: "badge badge-dashed" },
        issued: { text: "Given", className: "badge" },
        received: { text: "Received", className: "badge badge-solid" },
        rejected: { text: "Turned down", className: "badge badge-muted" },
        cancelled: { text: "Cancelled", className: "badge badge-muted" }
    };

    async function loadRequests(quiet) {
        var list = $("requestList");
        if (!quiet) placeholder(list, "Loading requests…");

        var calls = [api("GET", "/admin/requests")];
        if (can("requests.make")) calls.push(api("GET", "/admin/stock/catalog"));

        var results = await Promise.all(calls);
        stock.requests = results[0].requests;
        stock.departments = results[0].departments || stock.departments;
        if (results[1]) stock.catalog = results[1].items;

        renderRequests();
    }

    function renderRequests() {
        var list = $("requestList");
        list.textContent = "";

        if (can("requests.manage")) {
            var waiting = stock.requests.filter(function (r) { return r.status === "waiting"; });
            var given = stock.requests.filter(function (r) { return r.status === "issued"; });
            var done = stock.requests.filter(function (r) { return r.status !== "waiting" && r.status !== "issued"; });

            list.appendChild(el("h2", { className: "section-title first", text: "Waiting to be issued (" + waiting.length + ")" }));
            if (!waiting.length) list.appendChild(el("p", { className: "empty", text: "No requests are waiting." }));
            waiting.forEach(function (r) { list.appendChild(requestCard(r)); });

            if (given.length) {
                list.appendChild(el("h2", { className: "section-title", text: "Given, waiting for staff to confirm (" + given.length + ")" }));
                given.forEach(function (r) { list.appendChild(requestCard(r)); });
            }

            if (done.length) {
                list.appendChild(el("h2", { className: "section-title", text: "Done" }));
                done.forEach(function (r) { list.appendChild(requestCard(r)); });
            }
            return;
        }

        list.appendChild(el("h2", { className: "section-title first", text: "My requests" }));
        if (!stock.requests.length) {
            list.appendChild(el("p", { className: "empty", text: "You haven't asked for anything yet." }));
            return;
        }
        stock.requests.forEach(function (r) { list.appendChild(requestCard(r)); });
    }

    function requestCard(request) {
        var actions = el("div", { className: "booking-actions" });
        var badge = REQUEST_BADGE[request.status] || { text: request.status, className: "badge" };
        var manager = can("requests.manage");

        var lines = el("ul", { className: "doc-lines" }, request.lines.map(function (line) {
            var text = line.itemName + ": " + qty(line.quantity) + " " + line.unit;
            if (line.issued !== null && line.issued !== undefined) {
                text += line.issued === line.quantity ? " · given" : " · given " + qty(line.issued);
            }
            return el("li", { text: text });
        }));

        var info = [];
        if (request.status === "issued" || request.status === "received") {
            info.push("Given by " + request.issuedByName + " · " + bookedAt(request.issuedAt) + (request.issueNote ? ": " + request.issueNote : ""));
        }
        if (request.status === "received") info.push("Received " + bookedAt(request.receivedAt));
        if (request.status === "rejected") {
            info.push("Turned down by " + request.issuedByName + (request.rejectReason ? ": " + request.rejectReason : ""));
        }

        var card = el("article", { className: "doc-card is-" + request.status, "data-key": "request-" + request._id }, [
            el("div", { className: "staff-top" }, [
                el("h3", { className: "staff-name", text: request.ref + " · " + request.department }),
                el("div", { className: "badges" }, [el("span", { className: badge.className, text: badge.text })])
            ]),
            el("p", {
                className: "stock-meta",
                text: (request.mine ? "Asked " : "Asked by " + request.requestedByName + " · ") + bookedAt(request.createdAt)
            }),
            lines,
            request.note ? el("p", { className: "stock-notes", text: "Note: " + request.note }) : null,
            info.length ? el("p", { className: "doc-info", text: info.join(" · ") }) : null,
            actions
        ]);

        function busy(on) {
            actions.querySelectorAll("button, input").forEach(function (b) {
                b.disabled = on;
            });
        }

        async function send(path, body, done) {
            busy(true);
            try {
                await api("POST", "/admin/requests/" + request._id + "/" + path, body);
                toast(done);
                if (manager) load("stock", true);
                else loadRequests(true).catch(showLoadError);
            } catch (error) {
                if (error.status !== 401) toast(error.message, true);
                renderActions();
            }
        }

        function openIssue() {
            var numbers = [];
            var fields = [];

            request.lines.forEach(function (line, index) {
                var item = itemById(String(line.itemId));
                var inStock = item ? item.quantity : 0;
                var id = "issue-" + request._id + "-" + index;
                var number = bigNumber(id, { unit: line.unit, value: Math.min(line.quantity, inStock), max: line.quantity, autofocus: index === 0 });
                numbers.push(number);
                fields.push(sheetField(id, line.itemName, [number.node],
                    "Asked for " + amountText(line.quantity, line.unit) + " · " + amountText(inStock, line.unit) + " in stock"));
            });

            var noteId = "issue-note-" + request._id;
            var note = el("input", { id: noteId, type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: only 1 soap left" });
            fields.push(sheetField(noteId, "Note (optional)", [note]));

            openSheet({
                kicker: "Issue a request",
                title: request.ref + " · " + request.department,
                sub: "Asked by " + request.requestedByName + " · " + bookedAt(request.createdAt) + (request.note ? " · " + request.note : ""),
                fields: fields,
                submitText: "Give these",
                onSubmit: async function (ctx) {
                    var body = { note: note.value.trim(), lines: [] };

                    for (var i = 0; i < request.lines.length; i += 1) {
                        var line = request.lines[i];
                        var n = numbers[i].value();
                        if (isNaN(n) || n < 0 || n > line.quantity) {
                            return ctx.problem("For " + line.itemName + ", give 0 to " + amountText(line.quantity, line.unit) + ".", numbers[i].input);
                        }
                        if (numbers[i].whole && !Number.isInteger(n)) {
                            return ctx.problem(line.itemName + " is counted in " + line.unit + ": please use a whole number.", numbers[i].input);
                        }
                        body.lines.push({ itemId: line.itemId, issued: n });
                    }

                    if (body.lines.every(function (l) { return l.issued === 0; })) {
                        return ctx.problem("Nothing to give? Close this and press Turn down instead, saying why.", numbers[0].input);
                    }

                    await api("POST", "/admin/requests/" + request._id + "/issue", body);
                    toast(request.ref + " given to " + request.requestedByName + ". The stock has gone down.");
                    await load("stock", true);
                }
            });
        }

        function askReject() {
            actions.textContent = "";
            var id = "reject-" + request._id;
            var input = el("input", { id: id, type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: ask again next week" });
            var form = el("form", { className: "staff-reset", novalidate: true }, [
                el("div", { className: "room-field" }, [el("label", { for: id, text: "Why? They will see this." }), input]),
                el("button", { type: "submit", className: "btn btn-primary btn-small", text: "Turn down" }),
                button("Cancel", "btn-ghost", renderActions)
            ]);
            form.addEventListener("submit", function (event) {
                event.preventDefault();
                send("reject", { reason: input.value.trim() }, request.ref + " turned down.");
            });
            actions.appendChild(form);
            input.focus();
        }

        function askCancel() {
            actions.textContent = "";
            var keep = button("Keep it", "btn-ghost", renderActions);
            actions.appendChild(el("p", { className: "confirm-text", text: "Cancel " + request.ref + "?" }));
            actions.appendChild(button("Yes, cancel", "btn-primary", function () {
                send("cancel", null, request.ref + " cancelled.");
            }));
            actions.appendChild(keep);
            keep.focus();
        }

        function renderActions() {
            actions.textContent = "";

            if (request.mine && request.status === "issued") {
                actions.appendChild(button("I received it", "btn-primary", function () {
                    send("received", null, "Thank you. " + request.ref + " is marked as received.");
                }));
            }
            if (request.mine && request.status === "waiting") actions.appendChild(button("Cancel request", "btn-ghost", askCancel));
            if (manager && request.status === "waiting") {
                actions.appendChild(button("Issue", "btn-primary", openIssue));
                actions.appendChild(button("Turn down", "btn-ghost", askReject));
            }

            actions.hidden = !actions.children.length;
        }

        renderActions();
        return card;
    }

    /* Staff: ask for supplies, in a big form */
    function openRequestForm() {
        if (!stock.catalog.length) {
            toast("There are no items to ask for yet. Ask the manager to add them.", true);
            return;
        }

        var dept = choiceChips("For which department?", stock.departments.map(function (d) {
            return { value: d, label: d };
        }), user.department || "");

        var linesBox = el("div", { className: "request-lines" });
        var count = 0;

        function catalogItem(id) {
            return stock.catalog.filter(function (i) { return i._id === id; })[0] || null;
        }

        function addLine() {
            count += 1;
            var id = "requestItem-" + count;
            var select = itemSelect(id, stock.catalog, "", true);
            var number = bigNumber(id + "-qty", { unit: "", min: 0 });

            select.addEventListener("change", function () {
                var item = catalogItem(select.value);
                if (item && !number.input.value) number.input.value = "1";
                number.setUnit(item ? item.unit : "");
            });

            var row = el("div", { className: "request-line" }, [
                sheetField(id, "Item", [select]),
                sheetField(id + "-qty", "How many?", [number.node]),
                el("button", {
                    type: "button",
                    className: "link-btn line-remove-link",
                    text: "Remove this item",
                    onclick: function () {
                        if (linesBox.children.length > 1) row.remove();
                    }
                })
            ]);

            linesBox.appendChild(row);
            return select;
        }

        addLine();

        var note = el("input", { id: "requestNote", type: "text", maxlength: "200", autocomplete: "off", placeholder: "For example: for rooms 1–6" });

        openSheet({
            kicker: "Ask for supplies",
            title: "What do you need?",
            sub: "The manager issues it; then you confirm you received it.",
            fields: [
                dept.node,
                linesBox,
                el("button", { type: "button", className: "btn btn-ghost add-line-big", text: "+ Add another item", onclick: function () { addLine().focus(); } }),
                sheetField("requestNote", "Note (optional)", [note])
            ],
            submitText: "Send request",
            onSubmit: async function (ctx) {
                if (!dept.value()) return ctx.problem("Choose the department.", { focus: dept.focus });

                var lines = [];
                var rows = linesBox.querySelectorAll(".request-line");

                for (var i = 0; i < rows.length; i += 1) {
                    var select = rows[i].querySelector("select");
                    var input = rows[i].querySelector(".big-number-input");
                    if (!select.value && !input.value) continue;
                    if (!select.value) return ctx.problem("Choose the item.", select);

                    var item = catalogItem(select.value);
                    var n = readNumber(input.value);
                    if (isNaN(n) || n <= 0) return ctx.problem("Enter how many you need.", input);
                    if (item && isWholeUnit(item.unit) && !Number.isInteger(n)) {
                        return ctx.problem(item.name + " is counted in " + item.unit + ": please use a whole number.", input);
                    }
                    lines.push({ itemId: select.value, quantity: n });
                }

                if (!lines.length) return ctx.problem("Choose at least one item.", rows[0].querySelector("select"));

                var data = await api("POST", "/admin/requests", { department: dept.value(), note: note.value.trim(), lines: lines });
                toast(data.request.ref + " sent. The manager will issue it.");
                loadRequests(true).catch(showLoadError);
            }
        });

        if (dept.value()) linesBox.querySelector("select").focus();
    }

    $("newRequestButton").addEventListener("click", openRequestForm);

    /* ----- Purchases ----- */

    async function loadPurchases(quiet) {
        var list = $("purchaseList");
        if (!quiet) placeholder(list, "Loading purchases…");

        var data = await api("GET", "/admin/purchases");
        stock.purchases = data.purchases;
        renderPurchases();
    }

    function renderPurchases() {
        var list = $("purchaseList");
        var waiting = stock.purchases.filter(function (p) { return p.status === "waiting"; });
        var done = stock.purchases.filter(function (p) { return p.status !== "waiting"; });

        list.textContent = "";
        list.appendChild(el("h2", { className: "section-title first", text: "Waiting to be checked in (" + waiting.length + ")" }));
        if (!waiting.length) {
            list.appendChild(el("p", {
                className: "empty",
                text: can("purchases.record") ? "Nothing is waiting. Record a purchase when you buy stock." : "Nothing is waiting. The owner records purchases; you check them in here when they arrive."
            }));
        }
        waiting.forEach(function (p) { list.appendChild(purchaseCard(p)); });

        if (done.length) {
            list.appendChild(el("h2", { className: "section-title", text: "Earlier purchases" }));
            done.forEach(function (p) { list.appendChild(purchaseCard(p)); });
        }
    }

    function purchaseCard(purchase) {
        var actions = el("div", { className: "booking-actions" });
        var prices = purchase.total !== undefined;
        var badges = [];

        if (purchase.status === "waiting") badges.push(el("span", { className: "badge badge-dashed", text: "Waiting to be checked in" }));
        if (purchase.status === "received") badges.push(el("span", { className: "badge badge-solid", text: "Checked in" }));
        if (purchase.short) badges.push(el("span", { className: "badge badge-dashed", text: "Short" }));
        if (purchase.status === "cancelled") badges.push(el("span", { className: "badge badge-muted", text: "Cancelled" }));

        var lines = el("ul", { className: "doc-lines" }, purchase.lines.map(function (line) {
            var text = line.itemName + ": " + qty(line.quantity) + " " + line.unit;
            if (prices) text += " × " + formatRwf(line.unitCost) + " = " + formatRwf(Math.round(line.quantity * line.unitCost));
            if (line.received !== null && line.received !== undefined) {
                text += line.received === line.quantity ? " · all came in" : " · came in: " + qty(line.received);
            }
            return el("li", { className: line.received !== null && line.received < line.quantity ? "is-short" : null, text: text });
        }));

        var info = [];
        if (purchase.status === "received") {
            info.push("Checked in by " + purchase.receivedByName + " · " + bookedAt(purchase.receivedAt) + (purchase.receiveNote ? ": " + purchase.receiveNote : ""));
        }
        if (purchase.status === "cancelled") info.push("Cancelled by " + purchase.cancelledByName + " · " + bookedAt(purchase.cancelledAt));

        var card = el("article", { className: "doc-card is-" + purchase.status, "data-key": "purchase-" + purchase._id }, [
            el("div", { className: "staff-top" }, [
                el("h3", { className: "staff-name", text: purchase.ref + " · " + purchase.supplier }),
                el("div", { className: "badges" }, badges)
            ]),
            el("p", {
                className: "stock-meta",
                text: "Bought " + shortDay(purchase.day) + " · recorded by " + purchase.createdByName + (prices ? " · total " + formatRwf(purchase.total) : "")
            }),
            lines,
            purchase.note ? el("p", { className: "stock-notes", text: "Note: " + purchase.note }) : null,
            info.length ? el("p", { className: "doc-info", text: info.join(" · ") }) : null,
            actions
        ]);

        function busy(on) {
            actions.querySelectorAll("button, input").forEach(function (b) {
                b.disabled = on;
            });
        }

        async function send(path, body, done) {
            busy(true);
            try {
                await api("POST", "/admin/purchases/" + purchase._id + "/" + path, body);
                toast(done);
                load("stock", true);
            } catch (error) {
                if (error.status !== 401) toast(error.message, true);
                renderActions();
            }
        }

        function openReceive() {
            var numbers = [];
            var fields = [];

            purchase.lines.forEach(function (line, index) {
                var id = "receive-" + purchase._id + "-" + index;
                var number = bigNumber(id, { unit: line.unit, value: line.quantity, max: line.quantity, autofocus: index === 0 });
                numbers.push(number);
                fields.push(sheetField(id, line.itemName + ": how many came in?", [number.node], "Bought " + amountText(line.quantity, line.unit)));
            });

            var noteId = "receive-note-" + purchase._id;
            var note = el("input", { id: noteId, type: "text", maxlength: "300", autocomplete: "off", placeholder: "Anything missing or damaged?" });
            fields.push(sheetField(noteId, "Note (optional)", [note]));

            openSheet({
                kicker: "Check in a purchase",
                title: purchase.ref + " · " + purchase.supplier,
                sub: "Bought " + shortDay(purchase.day) + " · recorded by " + purchase.createdByName,
                fields: fields,
                submitText: "Add to stock",
                onSubmit: async function (ctx) {
                    var body = { note: note.value.trim(), lines: [] };

                    for (var i = 0; i < purchase.lines.length; i += 1) {
                        var line = purchase.lines[i];
                        var n = numbers[i].value();
                        if (isNaN(n) || n < 0 || n > line.quantity) {
                            return ctx.problem("For " + line.itemName + ", enter 0 to " + amountText(line.quantity, line.unit) + ".", numbers[i].input);
                        }
                        if (numbers[i].whole && !Number.isInteger(n)) {
                            return ctx.problem(line.itemName + " is counted in " + line.unit + ": please use a whole number.", numbers[i].input);
                        }
                        body.lines.push({ itemId: line.itemId, received: n });
                    }

                    await api("POST", "/admin/purchases/" + purchase._id + "/receive", body);
                    toast(purchase.ref + " checked in. The stock has gone up.");
                    await load("stock", true);
                }
            });
        }

        function askCancel() {
            actions.textContent = "";
            var keep = button("Keep it", "btn-ghost", renderActions);
            actions.appendChild(el("p", { className: "confirm-text", text: "Cancel " + purchase.ref + "? It won't count towards the budget." }));
            actions.appendChild(button("Yes, cancel", "btn-primary", function () {
                send("cancel", null, purchase.ref + " cancelled.");
            }));
            actions.appendChild(keep);
            keep.focus();
        }

        function renderActions() {
            actions.textContent = "";
            if (purchase.status === "waiting" && can("purchases.receive")) actions.appendChild(button("Check in", "btn-primary", openReceive));
            if (purchase.status === "waiting" && can("purchases.record")) actions.appendChild(button("Cancel purchase", "btn-ghost", askCancel));
            actions.hidden = !actions.children.length;
        }

        renderActions();
        return card;
    }

    /* Owner: record what was bought, in a big form */
    /* prefill: [{ item, quantity }] from "+ Add stock" or "Buy these" */
    function openPurchaseForm(prefill) {
        var items = stock.items.filter(function (i) { return i.active; });
        prefill = Array.isArray(prefill) ? prefill.filter(function (p) { return p.item && p.item.active; }) : [];
        var budget = null;
        var budgetMonth = "";

        if (!items.length) {
            toast("Add the items to the stock list first (Items, then Add item).", true);
            return;
        }

        var supplier = el("input", { id: "purchaseSupplier", type: "text", maxlength: "80", autocomplete: "off", placeholder: "For example: Simba Supermarket", "data-autofocus": "true" });
        var day = el("input", { id: "purchaseDay", type: "date", max: kigaliToday(), value: kigaliToday() });
        var linesBox = el("div", { className: "purchase-lines" });
        var totalLine = el("p", { className: "purchase-total" });
        var budgetBox = el("div", { className: "budget-check", "aria-live": "polite" });
        var count = 0;

        function readLines() {
            return Array.prototype.map.call(linesBox.querySelectorAll(".purchase-line"), function (row) {
                var select = row.querySelector("select");
                var qtyInput = row.querySelector(".line-qty-input");
                var costInput = row.querySelector(".line-cost-input");
                return {
                    row: row,
                    item: itemById(select.value),
                    select: select,
                    qtyInput: qtyInput,
                    costInput: costInput,
                    quantity: readNumber(qtyInput.value),
                    unitCost: readNumber(costInput.value)
                };
            });
        }

        function update() {
            var total = 0;
            var byCategory = {};

            readLines().forEach(function (line) {
                var sum = line.item && line.quantity > 0 && line.unitCost >= 0 ? Math.round(line.quantity * line.unitCost) : 0;
                line.row.querySelector(".line-sum").textContent = sum ? "= " + formatRwf(sum) : "";
                total += sum;
                if (line.item && sum) byCategory[line.item.category] = (byCategory[line.item.category] || 0) + sum;
            });

            totalLine.textContent = "Total " + formatRwf(total);
            budgetBox.textContent = "";

            if (!budget) return;
            Object.keys(byCategory).forEach(function (category) {
                var row = budget.rows.filter(function (r) { return r.category === category; })[0];
                if (!row || row.budget === null) return;
                var after = row.spent + byCategory[category];
                var over = after - row.budget;
                budgetBox.appendChild(el("p", {
                    className: over > 0 ? "is-over" : null,
                    text: category + ": " + formatRwf(after) + " of the " + formatRwf(row.budget) + " " + monthName(budget.month) + " budget" +
                        (over > 0 ? " · over by " + formatRwf(over) : " · " + formatRwf(-over) + " left")
                }));
            });
        }

        async function checkBudget() {
            var month = (day.value || kigaliToday()).slice(0, 7);
            if (month === budgetMonth) return;
            budgetMonth = month;
            try {
                budget = await api("GET", "/admin/stock/budget?month=" + month);
            } catch (error) {
                budget = null;
            }
            update();
        }

        function addLine(preItem, preQuantity) {
            count += 1;
            var id = "purchaseItem-" + count;
            var select = itemSelect(id, items, preItem ? preItem._id : "", false);
            var amount = el("input", { id: id + "-qty", type: "text", inputmode: "decimal", autocomplete: "off", className: "line-qty-input" });
            var cost = el("input", { id: id + "-cost", type: "text", inputmode: "numeric", autocomplete: "off", className: "line-cost-input" });
            var unit = el("span", { className: "input-unit", text: "" });

            select.addEventListener("change", function () {
                var item = itemById(select.value);
                unit.textContent = item ? item.unit : "";
                if (item && cost.value === "" && item.unitCost) cost.value = String(item.unitCost);
                update();
            });

            var row = el("div", { className: "purchase-line" }, [
                sheetField(id, "Item", [select]),
                el("div", { className: "sheet-pair" }, [
                    sheetField(id + "-qty", "How many", [el("div", { className: "input-with-unit" }, [amount, unit])]),
                    sheetField(id + "-cost", "Price for one", [el("div", { className: "input-with-unit" }, [cost, el("span", { className: "input-unit", text: "RWF" })])])
                ]),
                el("div", { className: "purchase-line-foot" }, [
                    el("p", { className: "line-sum" }),
                    el("button", {
                        type: "button",
                        className: "link-btn line-remove-link",
                        text: "Remove this item",
                        onclick: function () {
                            if (linesBox.children.length > 1) {
                                row.remove();
                                update();
                            }
                        }
                    })
                ])
            ]);

            if (preItem) {
                unit.textContent = preItem.unit;
                if (preItem.unitCost) cost.value = String(preItem.unitCost);
                if (preQuantity) amount.value = String(preQuantity);
            }

            linesBox.appendChild(row);
            return select;
        }

        if (prefill.length) {
            prefill.forEach(function (p) { addLine(p.item, p.quantity); });
        } else {
            addLine();
        }

        // the owner can also check it in: already in the store room? Then the stock goes up now
        var inStore = null;
        var inStoreField = null;
        if (can("purchases.receive")) {
            inStore = el("input", { type: "checkbox", id: "purchaseInStore" });
            inStoreField = el("div", { className: "sheet-check" }, [
                el("label", { className: "check-line", for: "purchaseInStore" }, [inStore, " It's already in the store room: add it to the stock now"]),
                el("p", { className: "help", text: "Leave it unticked when the manager receives the delivery: they check it in under Purchases." })
            ]);
        }

        var note = el("input", { id: "purchaseNote", type: "text", maxlength: "300", autocomplete: "off", placeholder: "For example: delivered on Friday" });
        var paidWith = choiceChips("How was the supplier paid?", PAY_METHODS, "cash");

        var opened = openSheet({
            kicker: "Record a purchase",
            title: "What did you buy?",
            sub: can("purchases.receive")
                ? "The stock goes up when it is checked in. Already in the store room? Tick the box at the end."
                : "The stock goes up when the manager checks it in.",
            wide: true,
            fields: [
                el("div", { className: "sheet-pair" }, [
                    sheetField("purchaseSupplier", "Where was it bought?", [supplier]),
                    sheetField("purchaseDay", "Day bought", [day])
                ]),
                linesBox,
                el("button", { type: "button", className: "btn btn-ghost add-line-big", text: "+ Add another item", onclick: function () { addLine().focus(); } }),
                totalLine,
                budgetBox,
                paidWith.node,
                sheetField("purchaseNote", "Note (optional)", [note]),
                inStoreField
            ],
            submitText: "Save purchase",
            onSubmit: async function (ctx) {
                if (!supplier.value.trim()) return ctx.problem("Enter where it was bought.", supplier);

                if (!paidWith.value()) return ctx.problem("Choose how the supplier was paid.", { focus: paidWith.focus });
                var body = { supplier: supplier.value.trim(), day: day.value, note: note.value.trim(), paidWith: paidWith.value(), lines: [] };
                var lines = readLines();

                for (var i = 0; i < lines.length; i += 1) {
                    var line = lines[i];
                    if (!line.select.value && !line.qtyInput.value && !line.costInput.value) continue;
                    if (!line.item) return ctx.problem("Choose the item.", line.select);
                    if (isNaN(line.quantity) || line.quantity <= 0) {
                        return ctx.problem("Enter how many " + line.item.unit + " of " + line.item.name + ".", line.qtyInput);
                    }
                    if (isWholeUnit(line.item.unit) && !Number.isInteger(line.quantity)) {
                        return ctx.problem(line.item.name + " is counted in " + line.item.unit + ": please use a whole number.", line.qtyInput);
                    }
                    if (isNaN(line.unitCost) || !Number.isInteger(line.unitCost)) {
                        return ctx.problem("Enter the price for one " + line.item.name + " (whole RWF).", line.costInput);
                    }
                    body.lines.push({ itemId: line.item._id, quantity: line.quantity, unitCost: line.unitCost });
                }

                if (!body.lines.length) return ctx.problem("Add at least one item.", lines[0].select);

                var data = await api("POST", "/admin/purchases", body);
                var warn = data.warnings.map(function (w) {
                    return " Over the " + w.category + " budget by " + formatRwf(w.over) + ".";
                }).join("");

                if (inStore && inStore.checked) {
                    try {
                        await api("POST", "/admin/purchases/" + data.purchase._id + "/receive", {
                            note: "Checked in when it was recorded",
                            lines: body.lines.map(function (line) { return { itemId: line.itemId, received: line.quantity }; })
                        });
                        toast(data.purchase.ref + " saved (" + formatRwf(data.purchase.total) + ") and added to the stock." + warn, Boolean(warn));
                    } catch (error) {
                        toast(data.purchase.ref + " saved, but it couldn't be checked in: " + error.message + " Check it in under Purchases.", true);
                    }
                } else {
                    toast(data.purchase.ref + " saved (" + formatRwf(data.purchase.total) + "). The manager checks it in when it arrives." + warn, Boolean(warn));
                }
                load("stock", true);
            }
        });

        opened.form.addEventListener("input", update);
        day.addEventListener("change", checkBudget);
        update();
        checkBudget();
    }

    $("newPurchaseButton").addEventListener("click", function () { openPurchaseForm(); });

    /* ----- Budget (owner) ----- */

    async function loadBudget() {
        if (!stock.budgetMonth) stock.budgetMonth = kigaliToday().slice(0, 7);
        $("budgetMonth").value = stock.budgetMonth;
        $("budgetMessage").textContent = "";

        var data = await api("GET", "/admin/stock/budget?month=" + stock.budgetMonth);
        renderBudget(data);
    }

    function renderBudget(data, copiedFrom) {
        var table = $("budgetTable");
        table.textContent = "";
        table.appendChild(el("caption", { className: "visually-hidden", text: "Budget and spending for " + monthName(data.month) }));
        table.appendChild(el("thead", {}, [el("tr", {}, ["Category", "Budget (RWF)", "Spent", "Left"].map(function (h, i) {
            return el("th", { scope: "col", className: i === 0 ? "room-col" : null, text: h });
        }))]));

        var body = el("tbody");

        data.rows.forEach(function (row) {
            var id = "budget-" + row.category.replace(/[^a-z]/gi, "");
            var value = copiedFrom ? copiedFrom[row.category] : row.budget;
            var input = el("input", {
                id: id,
                type: "number",
                inputmode: "numeric",
                min: "0",
                step: "1000",
                "data-category": row.category,
                "aria-label": "Budget for " + row.category,
                placeholder: "No budget"
            });
            if (value !== null && value !== undefined) input.value = String(value);

            var over = row.budget !== null && row.spent > row.budget;
            var used = row.budget ? Math.min(100, Math.round((row.spent / row.budget) * 100)) : 0;

            body.appendChild(el("tr", { className: over ? "is-over" : null }, [
                el("th", { scope: "row", className: "room-col", text: row.category }),
                el("td", {}, [input]),
                el("td", {}, [
                    el("span", { text: formatRwf(row.spent) }),
                    row.budget ? el("span", { className: "budget-bar", "aria-hidden": "true" }, [el("span", { style: "width:" + used + "%" })]) : null
                ]),
                el("td", {
                    className: over ? "is-low" : null,
                    text: row.budget === null ? "–" : over ? "Over by " + formatRwf(row.spent - row.budget) : formatRwf(row.budget - row.spent)
                })
            ]));
        });

        table.appendChild(body);

        var totalOver = data.hasBudget && data.totalSpent > data.totalBudget;
        table.appendChild(el("tfoot", {}, [el("tr", { className: "total-row" }, [
            el("th", { scope: "row", className: "room-col", text: "Total" }),
            el("td", { text: data.hasBudget ? formatRwf(data.totalBudget) : "–" }),
            el("td", { text: formatRwf(data.totalSpent) }),
            el("td", {
                className: totalOver ? "is-low" : null,
                text: !data.hasBudget ? "–" : totalOver ? "Over by " + formatRwf(data.totalSpent - data.totalBudget) : formatRwf(data.totalBudget - data.totalSpent)
            })
        ])]));

        $("budgetSummary").textContent = monthName(data.month) + ": " + formatRwf(data.totalSpent) + " spent" +
            (data.hasBudget ? " of " + formatRwf(data.totalBudget) + " budget." : ". No budget set yet.");
    }

    $("budgetMonth").addEventListener("change", function () {
        if (!this.value) return;
        stock.budgetMonth = this.value;
        loadBudget().catch(showLoadError);
    });

    $("budgetCopy").addEventListener("click", async function () {
        var month = stock.budgetMonth;
        var date = new Date(month + "-01T00:00:00Z");
        date.setUTCMonth(date.getUTCMonth() - 1);
        var previous = date.toISOString().slice(0, 7);

        try {
            var last = await api("GET", "/admin/stock/budget?month=" + previous);
            var current = await api("GET", "/admin/stock/budget?month=" + month);
            var copied = {};
            last.rows.forEach(function (row) {
                copied[row.category] = row.budget;
            });
            renderBudget(current, copied);
            $("budgetMessage").textContent = last.hasBudget
                ? "Copied from " + monthName(previous) + ". Press Save budget to keep it."
                : monthName(previous) + " had no budget to copy.";
        } catch (error) {
            if (error.status !== 401) toast(error.message, true);
        }
    });

    $("budgetForm").addEventListener("submit", async function (event) {
        event.preventDefault();
        var amounts = {};
        var message = $("budgetMessage");

        var inputs = $("budgetTable").querySelectorAll("input[data-category]");
        for (var i = 0; i < inputs.length; i += 1) {
            var value = inputs[i].value.trim();
            if (value !== "" && (!/^\d+$/.test(value))) {
                message.textContent = "Budgets are whole numbers of RWF.";
                inputs[i].focus();
                return;
            }
            amounts[inputs[i].getAttribute("data-category")] = value === "" ? null : Number(value);
        }

        message.textContent = "Saving…";

        try {
            var data = await api("PUT", "/admin/stock/budget", { month: stock.budgetMonth, amounts: amounts });
            renderBudget(data);
            message.textContent = "";
            toast("Budget for " + monthName(data.month) + " saved.");
        } catch (error) {
            message.textContent = error.status === 401 ? "" : error.message;
        }
    });

    /* ----- Changes: what was received, issued, counted or written off, newest first ----- */

    function changeRow(move) {
        var item = itemById(String(move.itemId));
        var unit = item ? item.unit : "";
        var what;
        if (move.type === "count") what = "Counted: " + amountText(move.quantity, unit) + " (" + signed(move.change) + ")";
        else if (move.type === "out" && move.department === "Sold") what = move.change > 0 ? "Back from a cancelled sale: " + amountText(move.quantity, unit) : "Sold " + amountText(move.quantity, unit);
        else if (move.type === "out") what = "Issued " + amountText(move.quantity, unit) + (move.department ? " to " + move.department : "");
        else if (move.type === "loss") what = "Written off " + amountText(move.quantity, unit) + " · " + (lossReasons()[move.reason] || "other").toLowerCase();
        else what = "Received " + amountText(move.quantity, unit);

        var meta = [formatDay(move.day, { weekday: "short", day: "numeric", month: "short" }), move.userName ? "by " + move.userName : ""];
        if (move.ref) meta.push(move.ref);
        if (move.unitCost && move.type === "in") meta.push(formatRwf(move.unitCost) + " each");

        return el("article", { className: "change-row is-" + move.type }, [
            el("div", {}, [
                el("p", { className: "change-what" }, [el("strong", { text: move.itemName }), " · " + what]),
                el("p", { className: "stock-meta", text: meta.filter(Boolean).join(" · ") }),
                move.note ? el("p", { className: "stock-notes", text: move.note }) : null
            ]),
            el("p", { className: "change-left", text: "Left: " + amountText(move.balanceAfter, unit) })
        ]);
    }

    async function loadChanges(more) {
        var list = $("stockChanges");
        var path = "/admin/stock/movements";

        if (more && stock.changesBefore) path += "?before=" + encodeURIComponent(stock.changesBefore);
        else {
            stock.changesBefore = "";
            placeholder(list, "Loading changes…");
        }

        var data = await api("GET", path);

        if (!more) list.textContent = "";

        if (!data.movements.length && !more) {
            list.appendChild(el("p", { className: "empty", text: "Nothing has been received, issued, counted or written off yet." }));
        }

        data.movements.forEach(function (move) {
            list.appendChild(changeRow(move));
        });

        var last = data.movements[data.movements.length - 1];
        stock.changesBefore = last ? last.createdAt : "";
        $("moreChanges").hidden = data.movements.length < 100;
    }

    $("moreChanges").addEventListener("click", function () {
        loadChanges(true).catch(showLoadError);
    });

    /* ----- Report: what came in, was used and remains, for a period -----
       Everyone who sees stock: the stock table in quantities, what is running low and how much to buy,
       write-offs and count differences.
       The owner also gets money: a summary with key figures, how the store value adds up,
       the period before, the stock table in RWF, budgets, spending by category and supplier,
       issues by department and stock used per room-night sold.
       "Print or save as PDF" prints all of it with the inn's name, who printed it, page numbers
       and lines to sign; "Download Excel" saves the same as an Excel file with one sheet per part. */

    function setPeriod(kind) {
        var today = kigaliToday();
        var first = today.slice(0, 8) + "01";

        if (kind === "month") {
            stock.reportFrom = first;
            stock.reportTo = today;
        } else if (kind === "last-month") {
            var lastDay = addDays(first, -1);
            stock.reportFrom = lastDay.slice(0, 8) + "01";
            stock.reportTo = lastDay;
        } else if (kind === "all") {
            stock.reportFrom = "all"; // the server starts at the first change ever recorded
            stock.reportTo = today;
        } else {
            stock.reportFrom = addDays(today, -6);
            stock.reportTo = today;
        }

        $("reportFrom").value = stock.reportFrom === "all" ? "" : stock.reportFrom;
        $("reportTo").value = stock.reportTo;
    }

    document.querySelectorAll("[data-period]").forEach(function (b) {
        b.addEventListener("click", function () {
            setPeriod(b.getAttribute("data-period"));
            loadReport().catch(showLoadError);
        });
    });

    ["reportFrom", "reportTo"].forEach(function (id) {
        $(id).addEventListener("change", function () {
            if (!$("reportFrom").value || !$("reportTo").value) return;
            stock.reportFrom = $("reportFrom").value;
            stock.reportTo = $("reportTo").value;
            loadReport().catch(showLoadError);
        });
    });

    /* Quantities or money in the stock table (money: owner only) */
    stock.reportView = "qty";

    function showReportView() {
        var money = stock.reportView === "money" && can("stock.prices");
        $("reportView").hidden = !can("stock.prices");
        $("reportQtyWrap").hidden = money;
        $("reportMoneyWrap").hidden = !money;
        document.querySelectorAll("[data-report-view]").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.getAttribute("data-report-view") === (money ? "money" : "qty")));
        });
    }

    document.querySelectorAll("[data-report-view]").forEach(function (b) {
        b.addEventListener("click", function () {
            stock.reportView = b.getAttribute("data-report-view");
            showReportView();
        });
    });

    /* ----- numbers and words ----- */

    function rwf(value) { return formatRwf(Math.round(Number(value || 0))); }

    function num(value) {
        var n = Math.round(Number(value || 0));
        return (n < 0 ? "−" : "") + Math.abs(n).toLocaleString("en-US");
    }

    function signedNum(value) {
        var n = Math.round(Number(value || 0));
        return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toLocaleString("en-US");
    }

    function longDay(text) { return formatDay(text, { day: "numeric", month: "short", year: "numeric" }); }
    function weekDay(text) { return formatDay(text, { weekday: "short", day: "numeric", month: "short" }); }
    function rangeText(from, to) { return longDay(from) + " – " + longDay(to); }

    function monthsText(months) {
        var name = function (m) { return formatDay(m + "-01", { month: "long", year: "numeric" }); };
        if (!months || !months.length) return "";
        return months.length === 1 ? name(months[0]) : name(months[0]) + " – " + name(months[months.length - 1]);
    }

    // +12%, −5%, Same, New, —
    function changeText(now, before) {
        now = Math.round(Number(now || 0));
        before = Math.round(Number(before || 0));
        if (!now && !before) return "—";
        if (!before) return "New";
        var p = Math.round(((now - before) / Math.abs(before)) * 100);
        return p === 0 ? "Same" : (p > 0 ? "+" : "−") + Math.abs(p) + "%";
    }

    function printedOn() {
        return new Date().toLocaleString("en-GB", {
            timeZone: "Africa/Kigali", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
        });
    }

    function boughtTotal(data) {
        return (data.spent || []).reduce(function (sum, row) { return sum + row.spent; }, 0);
    }

    /* ----- building blocks ----- */

    function moneyStat(amount, label, note, withSign) {
        var none = amount === null || amount === undefined;
        var n = none ? 0 : Math.round(Number(amount));
        var sign = withSign ? (n > 0 ? "+" : n < 0 ? "−" : "") : (n < 0 ? "−" : "");
        return el("div", { className: "stat is-static money-stat" }, [
            el("span", { className: "stat-number" }, none ? [el("span", { text: "—" })] : [
                el("span", { className: "stat-currency", text: sign + "RWF" }),
                el("span", { text: Math.abs(n).toLocaleString("en-US") })
            ]),
            el("span", { className: "stat-label", text: label }),
            el("span", { className: "stat-note", text: note })
        ]);
    }

    function staticStat(number, label, note) {
        return el("div", { className: "stat is-static" }, [
            el("span", { className: "stat-number", text: String(number) }),
            el("span", { className: "stat-label", text: label }),
            el("span", { className: "stat-note", text: note })
        ]);
    }

    /* A table with a caption. cols: [{ head, left }]; a cell is text or { text, className }.
       A "stack" table becomes one card per row on a phone (each amount under its heading);
       the roles keep it a table for screen readers when its look changes. */
    function dataTable(caption, cols, rows, total, extraClass) {
        var stack = / stack\b|^stack\b/.test(extraClass || "");
        var role = function (name) { return stack ? name : null; };

        function cell(value, i) {
            var c = cols[i] || {};
            var opts = value !== null && typeof value === "object" ? value : { text: value };
            var cls = [i === 0 ? "room-col" : "", c.left ? "is-left" : "", opts.className || ""].join(" ").trim() || null;
            var textValue = opts.text === undefined || opts.text === null ? "" : String(opts.text);
            return i === 0
                ? el("th", { scope: "row", className: cls, text: textValue, role: role("rowheader") })
                : el("td", { className: cls, text: textValue, "data-label": c.head, role: role("cell") });
        }

        var table = el("table", { className: "report-table money-table" + (extraClass ? " " + extraClass : ""), role: role("table") }, [
            el("caption", { text: caption }),
            el("thead", { role: role("rowgroup") }, [el("tr", { role: role("row") }, cols.map(function (c, i) {
                return el("th", { scope: "col", className: [i === 0 ? "room-col" : "", c.left ? "is-left" : ""].join(" ").trim() || null, text: c.head, role: role("columnheader") });
            }))]),
            el("tbody", { role: role("rowgroup") }, rows.map(function (row) {
                return el("tr", { role: role("row") }, row.map(cell));
            }))
        ]);
        if (total) {
            table.appendChild(el("tfoot", { role: role("rowgroup") }, [el("tr", { className: "total-row", role: role("row") }, total.map(cell))]));
        }

        return el("div", { className: "grid-wrap report-wrap", tabindex: "0", role: "region", "aria-label": caption }, [table]);
    }

    // kept for the tables that were here before
    function moneyTable(caption, heads, rows, total) {
        return dataTable(caption, heads.map(function (h) { return { head: h }; }), rows, total);
    }

    function note(text) { return el("p", { className: "report-note", text: text }); }
    function title(text) { return el("h2", { className: "section-title", text: text }); }
    function emptyNote(text) { return el("p", { className: "empty", text: text }); }

    /* ----- Charts: few words, one colour, the amount written next to each bar ----- */

    // "+12%", "−5%" or "" (nothing to compare with)
    function changeShort(now, before) {
        if (!before || !Math.round(before)) return "";
        var pct = Math.round((now - before) / Math.abs(before) * 100);
        return (pct > 0 ? "+" : pct < 0 ? "−" : "") + Math.abs(pct) + "%";
    }

    /* A ranked bar list: one line per thing, biggest first, the amount written at the end.
       rows: [{ label, value }]. A negative amount (an account below zero) is red, with a minus sign. */
    function barList(titleText, rows, options) {
        options = options || {};
        var shown = rows.filter(function (r) { return Math.round(r.value || 0) !== 0; });
        if (!options.keepOrder) shown.sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); });
        var max = Math.max.apply(null, shown.map(function (r) { return Math.abs(r.value); }).concat([1]));
        var total = shown.reduce(function (t, r) { return t + r.value; }, 0);

        var figure = el("figure", { className: "bar-list" }, [
            el("figcaption", { className: "mm-chart-title" }, [
                el("strong", { text: titleText }),
                el("span", { text: options.total === false || !shown.length ? "RWF" : formatRwf(total) })
            ])
        ]);
        if (!shown.length) {
            figure.appendChild(el("p", { className: "bar-empty", text: options.empty || "Nothing in this period." }));
            return figure;
        }
        figure.appendChild(el("ul", {}, shown.map(function (r) {
            var bar = el("span", { className: "bar-fill" + (r.value < 0 ? " is-negative" : "") });
            bar.style.width = Math.max(1, Math.round(Math.abs(r.value) / max * 100)) + "%";
            return el("li", {}, [
                el("span", { className: "bar-label", text: r.label }),
                el("span", { className: "bar-track", "aria-hidden": "true" }, [bar]),
                el("span", { className: "bar-value" + (r.value < 0 ? " is-negative" : ""), text: (r.value < 0 ? "−" : "") + num(Math.abs(r.value)) })
            ]);
        })));
        return figure;
    }

    /* ----- Month by month: one glowing white line on black, few words -----
       One measure per chart, the month names, and one % (the latest full month against
       the month before). This month (so far) is dashed and gets no % (half a month against
       a whole one would mislead). Point at or tap a month for its figures; with the
       keyboard, the arrow keys move along the months. Printing turns it white (admin.css). */

    var trendCount = 0;
    var SVG_NS = "http://www.w3.org/2000/svg";

    function svgEl(tag, attrs, children) {
        var node = document.createElementNS(SVG_NS, tag);
        Object.keys(attrs || {}).forEach(function (key) {
            if (attrs[key] !== null && attrs[key] !== undefined) node.setAttribute(key, String(attrs[key]));
        });
        (children || []).forEach(function (child) { if (child) node.appendChild(child); });
        return node;
    }

    // 1,250,000 -> 1.3M · 850,000 -> 850k · 900 -> 900
    function compactNumber(value) {
        var n = Math.abs(Math.round(value || 0));
        var sign = value < 0 ? "−" : "";
        if (n >= 1000000) return sign + (n / 1000000).toFixed(n >= 10000000 ? 0 : 1).replace(/\.0$/, "") + "M";
        if (n >= 1000) return sign + Math.round(n / 1000) + "k";
        return sign + n;
    }

    // the months worth drawing: from the first one with a value (at least the last two)
    function trendFrom(rows) {
        var first = rows.findIndex(function (r) { return r.line; });
        if (first < 0) first = rows.length - 2;
        return rows.slice(Math.max(0, Math.min(first, rows.length - 2)));
    }

    /* options: { title, months: [{ month, soFar, line }], tipName, extra?(m) -> [[label, text], …] } */
    function trendChart(options) {
        trendCount += 1;
        var id = "trend" + trendCount;
        var rows = options.months || [];

        // the latest full month, written at the top right: "Nov: RWF 1.2M"
        var lastFull = rows.length - 1 - (rows.length && rows[rows.length - 1].soFar ? 1 : 0);
        var latest = lastFull >= 0 ? rows[lastFull] : null;
        var head = el("div", { className: "trend-head" }, [
            el("h3", { className: "trend-title", text: options.title }),
            latest ? el("span", { className: "trend-side", text: shortMonth(latest.month) + ": RWF " + compactNumber(latest.line) }) : null
        ]);
        var tip = el("div", { className: "trend-tip", role: "status", "aria-live": "polite", hidden: true });
        var plot = el("div", { className: "trend-plot" });

        var figure = el("figure", {
            className: "trend",
            tabindex: "0",
            "aria-label": options.title + ": " + rows.map(function (r) {
                return monthOnly(r.month) + (r.soFar ? " so far" : "") + " " + rwf(r.line);
            }).join(", ") + ". Use the left and right arrow keys to read each month."
        }, [head, plot, tip]);

        var state = { width: 0, selected: -1, geometry: null };

        function percentAt(i) {
            if (i < 1 || rows[i].soFar) return "";
            return changeShort(rows[i].line, rows[i - 1].line);
        }

        function draw() {
            var width = Math.round(plot.clientWidth);
            if (!width || width === state.width) return;
            state.width = width;
            var height = 210;
            var top = 30;
            var bottom = 26;
            var side = 6;
            var innerH = height - top - bottom;
            var n = rows.length;
            var slot = (width - side * 2) / Math.max(n, 1);
            var max = Math.max.apply(null, rows.map(function (r) { return r.line || 0; }).concat([1])) * 1.1;
            var x = function (i) { return side + slot * (i + 0.5); };
            var y = function (v) { return top + innerH - Math.max(0, v) / max * innerH; };
            var base = top + innerH;

            var svg = svgEl("svg", { width: width, height: height, viewBox: "0 0 " + width + " " + height, "class": "trend-svg", "aria-hidden": "true", focusable: "false" }, [
                svgEl("defs", {}, [
                    svgEl("linearGradient", { id: id + "-area", x1: 0, y1: 0, x2: 0, y2: 1 }, [
                        svgEl("stop", { offset: "0%", "class": "trend-area-top" }),
                        svgEl("stop", { offset: "100%", "class": "trend-area-bottom" })
                    ]),
                    svgEl("filter", { id: id + "-glow", x: "-20%", y: "-40%", width: "140%", height: "180%" }, [
                        svgEl("feGaussianBlur", { stdDeviation: 3, result: "blur" }),
                        svgEl("feMerge", {}, [svgEl("feMergeNode", { "in": "blur" }), svgEl("feMergeNode", { "in": "SourceGraphic" })])
                    ])
                ])
            ]);
            svg.appendChild(svgEl("line", { x1: side, x2: width - side, y1: base, y2: base, "class": "trend-base" }));

            // the line and the soft light under it; this month (so far) dashed
            var points = rows.map(function (r, i) { return [x(i), y(r.line || 0)]; });
            var toPath = function (list) { return list.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(""); };
            if (points.length > 1) {
                svg.appendChild(svgEl("path", {
                    d: toPath(points) + "L" + points[points.length - 1][0].toFixed(1) + "," + base + "L" + points[0][0].toFixed(1) + "," + base + "Z",
                    "class": "trend-area", fill: "url(#" + id + "-area)"
                }));
            }
            var glow = svgEl("g", { "class": "trend-glow", filter: "url(#" + id + "-glow)" });
            var solid = points.slice(0, lastFull + 1);
            if (solid.length > 1) glow.appendChild(svgEl("path", { d: toPath(solid), "class": "trend-line" }));
            if (lastFull >= 0 && lastFull < points.length - 1) glow.appendChild(svgEl("path", { d: toPath(points.slice(lastFull)), "class": "trend-line is-so-far" }));
            svg.appendChild(glow);

            // one glowing dot and its % on the latest full month; a hollow dot on this month
            if (lastFull >= 0) {
                var p = points[lastFull];
                svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 10, "class": "trend-halo" }));
                svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 4.5, "class": "trend-dot" }));
                var change = percentAt(lastFull);
                if (change) {
                    var above = p[1] - 15 > 14;
                    var label = svgEl("text", { x: Math.min(Math.max(p[0], side + 20), width - side - 20), y: above ? p[1] - 15 : p[1] + 22, "class": "trend-pct", "text-anchor": "middle" });
                    label.textContent = change;
                    svg.appendChild(label);
                }
            }
            if (lastFull < points.length - 1) {
                var q = points[points.length - 1];
                svg.appendChild(svgEl("circle", { cx: q[0], cy: q[1], r: 3.5, "class": "trend-dot is-so-far" }));
            }

            // months along the bottom (every other one when they are close together)
            var every = slot < 30 ? 2 : 1;
            rows.forEach(function (r, i) {
                if ((n - 1 - i) % every !== 0) return;
                var text = svgEl("text", { x: x(i), y: height - 6, "class": "trend-month", "text-anchor": "middle" });
                text.textContent = shortMonth(r.month);
                svg.appendChild(text);
            });

            // where you point: a thin line and that month's figures
            var cross = svgEl("line", { x1: 0, x2: 0, y1: top - 6, y2: base, "class": "trend-cross", visibility: "hidden" });
            svg.appendChild(cross);
            rows.forEach(function (r, i) {
                var hit = svgEl("rect", { x: side + slot * i, y: 0, width: slot, height: height, "class": "trend-hit" });
                hit.addEventListener("pointerenter", function () { select(i); });
                hit.addEventListener("pointerdown", function () { select(i); });
                svg.appendChild(hit);
            });
            svg.addEventListener("pointerleave", function (event) { if (event.pointerType === "mouse") select(-1); });

            plot.textContent = "";
            plot.appendChild(svg);
            state.geometry = { x: x, cross: cross };
            if (state.selected >= 0) select(state.selected);
        }

        function select(i) {
            state.selected = i;
            var g = state.geometry;
            if (!g || i < 0 || i >= rows.length) {
                tip.hidden = true;
                if (g) g.cross.setAttribute("visibility", "hidden");
                return;
            }
            var r = rows[i];
            var cx = g.x(i);
            g.cross.setAttribute("x1", cx);
            g.cross.setAttribute("x2", cx);
            g.cross.setAttribute("visibility", "visible");
            var lines = [el("strong", { text: monthName(r.month) + (r.soFar ? " (so far)" : "") }),
                el("span", { text: options.tipName + ": " + rwf(r.line) })];
            (options.extra ? options.extra(r) : []).forEach(function (pair) { lines.push(el("span", { text: pair[0] + ": " + pair[1] })); });
            var change = percentAt(i);
            if (change) lines.push(el("span", { className: "trend-tip-change", text: change + " vs " + shortMonth(rows[i - 1].month) }));
            tip.replaceChildren.apply(tip, lines);
            tip.hidden = false;
            var tipW = tip.offsetWidth || 160;
            var left = Math.max(8, Math.min(plot.offsetLeft + cx - tipW / 2, figure.clientWidth - tipW - 8));
            tip.style.left = Math.round(left) + "px";
            tip.style.top = Math.round(plot.offsetTop + 4) + "px";
        }

        figure.addEventListener("keydown", function (event) {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                var next = state.selected < 0 ? rows.length - 1 : state.selected + (event.key === "ArrowRight" ? 1 : -1);
                select(Math.max(0, Math.min(rows.length - 1, next)));
            } else if (event.key === "Escape") {
                select(-1);
            }
        });
        figure.addEventListener("focusout", function () { select(-1); });

        // drawn at the real width, again whenever the width changes (turning a phone, opening a panel)
        if ("ResizeObserver" in window) new ResizeObserver(function () { draw(); }).observe(plot);
        else setTimeout(draw, 0);

        return figure;
    }

    function chartPair(a, b) {
        return el("div", { className: "chart-pair" }, [a, b]);
    }

    /* ----- the owner's summary ----- */

    function renderSummary(data, months) {
        var box = $("reportSummary");
        var more = $("reportSummaryMore");
        box.textContent = "";
        more.textContent = "";
        if (!data.totals) return;

        var t = data.totals;
        var bought = boughtTotal(data);
        var perNight = data.roomNights ? t.used / data.roomNights : null;

        // at a glance: four figures and two charts. For this month, each figure says how it
        // compares with the same days of last month.
        var same = months && months.sameDays && data.from === months.thisMonth + "-01" && data.to === months.sameDays.thisMonth.to ? months.sameDays : null;
        var versus = function (key, fallback) {
            if (!same) return fallback;
            var change = changeShort(same.thisMonth[key], same.lastMonth[key]);
            return change ? change + " vs " + monthOnly(months.lastMonth).slice(0, 3) + " (same days)" : fallback;
        };
        box.appendChild(title("At a glance"));
        box.appendChild(el("div", { className: "stats money-stats biz-stats is-four" }, [
            moneyStat(bought, "Bought", versus("bought", "Paid to suppliers")),
            moneyStat(t.used, "Used or sold", versus("used", "Out of the store")),
            moneyStat(t.writtenOff, "Thrown away", versus("writtenOff", "Expired, damaged, lost")),
            moneyStat(t.remaining, "In the store now", Math.round(t.corrections) ? "Counts: " + signedRwf(t.corrections) : "At the last price paid")
        ]));
        box.appendChild(chartPair(
            barList("Where the stock went", (data.departments || []).filter(function (d) { return d.value; }).map(function (d) {
                return { label: d.department, value: d.value };
            }).concat(t.writtenOff ? [{ label: "Thrown away", value: t.writtenOff }] : []), { empty: "Nothing left the store." }),
            barList("What was bought", (data.spent || []).map(function (r) { return { label: r.category, value: r.spent }; }), { empty: "Nothing was bought." })
        ));

        box = more; // every other figure goes behind "See all the figures"
        box.appendChild(title("Summary"));
        box.appendChild(el("div", { className: "stats money-stats" }, [
            moneyStat(t.corrections, "Count differences", t.corrections < 0 ? "Missing at counts" : t.corrections > 0 ? "Found at counts" : "Counts matched the record", true),
            moneyStat(perNight, "Used per room-night", data.roomNights ? plural(data.roomNights, "room-night sold", "room-nights sold") : "No confirmed room-nights")
        ]));

        // how the store value adds up
        var start = Math.round(t.atStart);
        var lines = [Math.round(t.received), Math.round(t.used), Math.round(t.writtenOff), Math.round(t.corrections)];
        var end = start + lines[0] - lines[1] - lines[2] + lines[3];
        var off = end - Math.round(t.remaining);

        box.appendChild(dataTable("How the store value adds up", [{ head: "Stock value", left: true }, { head: "RWF" }], [
            ["Value in store at the start (" + longDay(data.from) + ")", num(start)],
            ["+ Received into the store", num(lines[0])],
            ["− Used (issued to departments or sold)", num(lines[1])],
            ["− Expired, damaged or lost", num(lines[2])],
            [(lines[3] < 0 ? "− " : "+ ") + "Count differences", num(Math.abs(lines[3]))]
        ], ["= Value in store at the end (" + longDay(data.to) + ")", num(t.remaining)], "statement"));

        box.appendChild(el("p", {
            className: "report-check" + (Math.abs(off) <= 1 ? " is-ok" : " is-off"),
            text: Math.abs(off) <= 1 ? "✓ The figures add up." : "The figures are " + rwf(Math.abs(off)) + " apart. Check the stock history for this period."
        }));
        box.appendChild(note("Values use each item's last price paid."));

        // the period just before
        var p = data.previous;
        if (p) {
            var perBefore = p.roomNights ? p.used / p.roomNights : null;
            box.appendChild(dataTable("Compared with the period before (" + rangeText(p.from, p.to) + ")",
                [{ head: "Measure", left: true }, { head: "This period" }, { head: "Period before" }, { head: "Change" }], [
                    ["Paid to suppliers", rwf(bought), rwf(p.bought), changeText(bought, p.bought)],
                    ["Stock used", rwf(t.used), rwf(p.used), changeText(t.used, p.used)],
                    ["Written off", rwf(t.writtenOff), rwf(p.writtenOff), changeText(t.writtenOff, p.writtenOff)],
                    ["Count differences", signedRwf(t.corrections), signedRwf(p.corrections), changeText(Math.abs(t.corrections), Math.abs(p.corrections))],
                    ["Room-nights sold", String(data.roomNights), String(p.roomNights), changeText(data.roomNights, p.roomNights)],
                    ["Stock used per room-night", perNight === null ? "—" : rwf(perNight), perBefore === null ? "—" : rwf(perBefore),
                        perNight === null || perBefore === null ? "—" : changeText(perNight, perBefore)]
                ], null, "compare stack"));
        }
    }

    /* ----- the stock table: quantities, and money for the owner ----- */

    function renderStockTables(data, prices) {
        var table = $("reportTable");
        table.textContent = "";
        table.appendChild(el("caption", { className: "visually-hidden", text: "Stock quantities for the period" }));

        var heads = ["Item", "At start", "Received", "Used", "Expired / damaged", "Count differences", "Remaining"];
        table.appendChild(el("thead", {}, [el("tr", {}, heads.map(function (h, i) {
            return el("th", { scope: "col", className: i === 0 ? "room-col" : null, text: h });
        }))]));

        var body = el("tbody");
        var lastCategory = "";

        if (!data.rows.length) {
            body.appendChild(el("tr", {}, [el("td", { colspan: String(heads.length), className: "empty-cell", text: "No items yet." })]));
        }

        function itemCell(row, extra) {
            return el("th", { scope: "row", className: "room-col" }, [
                el("span", { className: "room-col-name", text: row.name }),
                el("span", { className: "room-col-count", text: extra + (row.active ? "" : " · archived") })
            ]);
        }

        function groupRow(row, span) {
            return el("tr", { className: "group-row" }, [el("th", { scope: "colgroup", colspan: String(span), text: row.category })]);
        }

        data.rows.forEach(function (row) {
            if (row.category !== lastCategory) {
                lastCategory = row.category;
                body.appendChild(groupRow(row, heads.length));
            }
            var lowNow = row.remaining <= 0 || (row.lowStockAt > 0 && row.remaining <= row.lowStockAt);
            body.appendChild(el("tr", {}, [
                itemCell(row, row.unit),
                el("td", { text: qty(row.atStart) }),
                el("td", { text: row.received ? "+" + qty(row.received) : "0" }),
                el("td", { text: row.used ? "−" + qty(row.used) : "0" }),
                el("td", { className: row.writtenOff ? "is-lost" : null, text: row.writtenOff ? "−" + qty(row.writtenOff) : "0" }),
                el("td", { text: row.corrections ? signed(row.corrections) : "0" }),
                el("td", { className: lowNow ? "is-low" : null, text: qty(row.remaining) + (lowNow ? " ⚠" : "") })
            ]));
        });
        table.appendChild(body);

        // the same items in RWF, at the last price paid
        var money = $("reportMoneyTable");
        money.textContent = "";
        if (!prices) return;

        money.appendChild(el("caption", { className: "visually-hidden", text: "Stock value for the period, in RWF" }));
        var moneyHeads = ["Item", "Price for one", "At start", "Received", "Used", "Written off", "Count differences", "Remaining"];
        money.appendChild(el("thead", {}, [el("tr", {}, moneyHeads.map(function (h, i) {
            return el("th", { scope: "col", className: i === 0 ? "room-col" : null, text: h });
        }))]));

        var moneyBody = el("tbody");
        lastCategory = "";
        data.rows.forEach(function (row) {
            if (row.category !== lastCategory) {
                lastCategory = row.category;
                moneyBody.appendChild(groupRow(row, moneyHeads.length));
            }
            moneyBody.appendChild(el("tr", {}, [
                itemCell(row, "RWF for one " + oneUnit(row.unit)),
                el("td", { text: num(row.unitCost) }),
                el("td", { text: num(row.atStartValue) }),
                el("td", { text: num(row.receivedValue) }),
                el("td", { text: num(row.usedValue) }),
                el("td", { className: row.writtenOffValue ? "is-lost" : null, text: num(row.writtenOffValue) }),
                el("td", { text: signedNum(row.correctionsValue) }),
                el("td", { text: num(row.remainingValue) })
            ]));
        });
        money.appendChild(moneyBody);

        if (data.rows.length && data.totals) {
            var t = data.totals;
            money.appendChild(el("tfoot", {}, [el("tr", { className: "total-row" }, [
                el("th", { scope: "row", className: "room-col", text: "Total (RWF)" }),
                el("td", { text: "" }),
                el("td", { text: num(t.atStart) }),
                el("td", { text: num(t.received) }),
                el("td", { text: num(t.used) }),
                el("td", { text: num(t.writtenOff) }),
                el("td", { text: signedNum(t.corrections) }),
                el("td", { text: num(t.remaining) })
            ])]));
        }
    }

    /* ----- running low now, and how much to buy ----- */

    function reorderRule(data) {
        return "Suggested amount: enough for " + data.reorderDays + " days at the rate used in the last " + data.reorderDays +
            " days, and at least twice the warning level, less what is already bought and on its way.";
    }

    function renderReorder(data, prices) {
        var box = $("reorderReport");
        box.textContent = "";
        $("reorderMore").textContent = "";
        box.appendChild(title("What to buy"));

        if (!data.reorder || !data.reorder.length) {
            box.appendChild(emptyNote("Nothing is running low right now."));
            return;
        }

        // at a glance: the item, what is left, what to buy (and its cost)
        var quick = [{ head: "Item", left: true }, { head: "Left" }, { head: "Buy" }];
        if (prices) quick.push({ head: "Cost" });
        var quickCost = 0;
        box.appendChild(dataTable("Running low today", quick, data.reorder.map(function (r) {
            var line = [r.name, { text: amountText(r.quantity, r.unit), className: r.quantity <= 0 ? "is-low" : null },
                { text: r.buy ? amountText(r.buy, r.unit) : "—", className: "is-strong" }];
            if (prices) {
                quickCost += r.buy ? r.cost || 0 : 0;
                line.push(r.buy ? num(r.cost) : "—");
            }
            return line;
        }), prices ? ["Total", "", "", num(quickCost)] : null, "reorder-quick stack"));

        box = $("reorderMore");
        box.appendChild(title("Running low: the details"));

        var cols = [{ head: "Item", left: true }, { head: "In stock" }, { head: "Warn at" }, { head: "Used in last " + data.reorderDays + " days" },
            { head: "On its way" }, { head: "Suggested to buy" }];
        if (prices) cols.push({ head: "Price for one" }, { head: "Estimated cost" });

        var cost = 0;
        var rows = data.reorder.map(function (r) {
            var line = [
                r.name,
                { text: amountText(r.quantity, r.unit), className: r.quantity <= 0 ? "is-low" : null },
                amountText(r.lowStockAt, r.unit),
                amountText(r.usedLately, r.unit),
                r.onOrder ? amountText(r.onOrder, r.unit) : "—",
                { text: r.buy ? amountText(r.buy, r.unit) : "—", className: "is-strong" }
            ];
            if (prices) {
                cost += r.cost || 0;
                line.push(rwf(r.unitCost), r.buy ? rwf(r.cost) : "—");
            }
            return line;
        });

        var total = prices ? ["Total", "", "", "", "", "", "", rwf(cost)] : null;
        box.appendChild(dataTable("Items at or below their warning level today", cols, rows, total, "reorder-list stack"));
        box.appendChild(note(reorderRule(data)));
    }

    /* ----- expired, damaged, spoiled or lost: by reason, then each one ----- */

    function renderLosses(data, prices) {
        var box = $("lossReport");
        box.textContent = "";
        if (!data.losses) return;

        box.appendChild(title("Expired and damaged in this period"));

        if (!data.losses.length) {
            box.appendChild(emptyNote("Nothing was written off in this period."));
            return;
        }

        var lostTotal = data.lossesByReason.reduce(function (sum, r) { return sum + (r.value || 0); }, 0);
        var times = data.lossesByReason.reduce(function (sum, r) { return sum + r.times; }, 0);

        box.appendChild(moneyTable("Written off, by reason",
            prices ? ["Reason", "Times", "Value"] : ["Reason", "Times"],
            data.lossesByReason.filter(function (r) { return r.times; }).map(function (r) {
                return prices ? [r.reasonText, String(r.times), rwf(r.value)] : [r.reasonText, String(r.times)];
            }),
            prices ? ["Total", String(times), rwf(lostTotal)] : ["Total", String(times)]));

        var cols = [{ head: "Day", left: true }, { head: "Item", left: true }, { head: "Amount", left: true }, { head: "Why", left: true },
            { head: "Note", left: true }, { head: "By", left: true }];
        if (prices) cols.push({ head: "Value" });

        box.appendChild(dataTable("Each write-off, newest first", cols, data.losses.map(function (l) {
            var line = [weekDay(l.day), l.itemName, amountText(l.quantity, l.unit), l.reasonText, l.note || "", l.userName || ""];
            if (prices) line.push(rwf(l.value));
            return line;
        }), null, "loss-list stack"));
    }

    /* ----- count differences: each correction to the record ----- */

    function renderCounts(data, prices) {
        var box = $("countReport");
        box.textContent = "";
        if (!data.counts) return;

        box.appendChild(title("Count differences in this period"));

        if (data.countsWaiting) {
            box.appendChild(el("p", {
                className: "report-check is-off",
                text: plural(data.countsWaiting, "count is", "counts are") + " waiting for approval and not in these figures yet."
            }));
        }

        if (!data.counts.length) {
            box.appendChild(emptyNote("Every count in this period matched the record."));
            return;
        }

        var cols = [{ head: "Day", left: true }, { head: "Item", left: true }, { head: "Record said" }, { head: "Counted" }, { head: "Difference" },
            { head: "Note", left: true }, { head: "Recorded by", left: true }];
        if (prices) cols.push({ head: "Value" });

        var sum = 0;
        var rows = data.counts.map(function (c) {
            var line = [weekDay(c.day), c.itemName, amountText(c.recorded, c.unit), amountText(c.counted, c.unit),
                { text: signed(c.change) + " " + (Math.abs(c.change) === 1 ? oneUnit(c.unit) : c.unit), className: "is-strong" }, c.note || "", c.userName || ""];
            if (prices) {
                sum += c.value || 0;
                line.push(signedRwf(c.value));
            }
            return line;
        });

        box.appendChild(dataTable("Each count that changed the record, newest first", cols, rows,
            prices ? ["Total", "", "", "", "", "", "", signedRwf(sum)] : null, "count-list stack"));
    }

    /* ----- spending and use (owner) ----- */

    function renderMoney(data) {
        var box = $("moneyReport");
        box.textContent = "";
        if (!data.departments) return;

        var spentTotal = boughtTotal(data);

        box.appendChild(title("Spending"));

        // budgets for the months the period touches
        var b = data.budget;
        var label = monthsText(b && b.months);
        if (!b || !b.hasBudget) {
            box.appendChild(emptyNote("No budget is set for " + label + ". Set one in the Budget tab to compare it here."));
        } else {
            var budgetSum = 0;
            var spentSum = 0;
            var rows = b.rows.filter(function (r) { return r.budget !== null || r.spent; }).map(function (r) {
                if (r.budget !== null) budgetSum += r.budget;
                spentSum += r.spent;
                var left = r.budget === null ? null : r.budget - r.spent;
                return [
                    r.category,
                    r.budget === null ? "Not set" : rwf(r.budget),
                    rwf(r.spent),
                    left === null ? "—" : left >= 0 ? rwf(left) : { text: "Over by " + rwf(-left), className: "is-over" }
                ];
            });
            var leftSum = budgetSum - spentSum;
            box.appendChild(dataTable("Budget and spending: " + label,
                [{ head: "Category", left: true }, { head: "Budget" }, { head: "Spent" }, { head: "Left" }], rows,
                ["Total", rwf(budgetSum), rwf(spentSum), leftSum >= 0 ? rwf(leftSum) : { text: "Over by " + rwf(-leftSum), className: "is-over" }], "budget-list stack"));
            box.appendChild(note("Budgets are for whole months, so this can include purchases outside the report dates."));
        }

        box.appendChild(moneyTable("Bought, by category", ["Category", "Spent"],
            data.spent.filter(function (r) { return r.spent; }).map(function (r) { return [r.category, rwf(r.spent)]; }),
            ["Total", rwf(spentTotal)]));

        var suppliers = data.suppliers || [];
        box.appendChild(dataTable("Bought, by supplier",
            [{ head: "Supplier", left: true }, { head: "Purchases" }, { head: "Spent" }],
            suppliers.length ? suppliers.map(function (s) { return [s.supplier, String(s.purchases), rwf(s.spent)]; }) : [["No purchases in this period", "", ""]],
            ["Total", String(suppliers.reduce(function (sum, s) { return sum + s.purchases; }, 0)), rwf(spentTotal)]));

        box.appendChild(title("Where the stock went"));

        var deptTotal = data.departments.reduce(function (sum, row) { return sum + row.value; }, 0);
        box.appendChild(moneyTable("Issued to departments, and sold", ["Department", "Times issued", "Value"],
            data.departments.filter(function (d) { return d.issues; }).map(function (d) { return [d.department, String(d.issues), rwf(d.value)]; }),
            ["Total", String(data.departments.reduce(function (sum, d) { return sum + d.issues; }, 0)), rwf(deptTotal)]));

        var used = (data.usedByCategory || []).filter(function (r) { return r.used; });
        var usedTotal = used.reduce(function (sum, r) { return sum + r.used; }, 0);
        var nights = data.roomNights || 0;
        var per = function (value) { return nights ? rwf(value / nights) : "—"; };
        box.appendChild(dataTable("Stock used per room-night sold (" + plural(nights, "room-night", "room-nights") + ", confirmed bookings)",
            [{ head: "Category", left: true }, { head: "Used" }, { head: "Per room-night" }],
            used.length ? used.map(function (r) { return [r.category, rwf(r.used), per(r.used)]; }) : [["Nothing was used in this period", "", ""]],
            ["Total", rwf(usedTotal), per(usedTotal)]));
        if (!nights) box.appendChild(note("There were no confirmed room-nights in this period, so there is no cost per room-night."));
    }

    /* ----- Month by month (owner): always calendar months, whatever dates are chosen above -----
       This month so far against the same days of last month; the last 6 months in two small
       charts and a table; spending by category per month; prices paid last month and this month. */

    // Jan, Feb … Sep (always three letters)
    function shortMonth(month) {
        return monthOnly(month).slice(0, 3);
    }

    function monthOnly(month) {
        return new Date(month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
    }

    function perNightOf(row) {
        return row.roomNights ? row.used / row.roomNights : null;
    }

    // the months worth showing: from the first one with anything in it (at least the last two)
    function monthsWithData(data) {
        var rows = data.months;
        var first = rows.findIndex(function (m) { return m.bought || m.used || m.writtenOff || m.corrections || m.roomNights || m.valueAtEnd; });
        if (first < 0) first = rows.length - 2;
        return rows.slice(Math.min(first, rows.length - 2));
    }

    function renderMonths(data) {
        var box = $("monthReport");
        var more = $("monthMore");
        box.textContent = "";
        more.textContent = "";
        if (!data) return;

        var rows = monthsWithData(data);
        var now = data.months[data.months.length - 1];
        var before = data.months[data.months.length - 2];
        var same = data.sameDays;
        var nowName = monthOnly(data.thisMonth);
        var beforeName = monthOnly(data.lastMonth);

        // at a glance: the stock used each month
        box.appendChild(trendChart({
            title: "Stock used each month",
            tipName: "Used or sold",
            extra: function (m) { return [["Bought", rwf(m.bought)]]; },
            months: trendFrom(data.months.map(function (m) { return Object.assign({}, m, { line: m.used }); }))
        }));
        var rises = (data.prices || []).filter(function (p) { return p.before !== null && p.now !== null && p.now > p.before; });
        if (rises.length) {
            box.appendChild(dataTable("Prices that went up since " + beforeName,
                [{ head: "Item", left: true }, { head: beforeName.slice(0, 3) }, { head: nowName.slice(0, 3) }, { head: "Up" }],
                rises.map(function (p) { return [p.itemName, num(p.before), num(p.now), { text: changeShort(p.now, p.before), className: "is-strong" }]; }),
                null, "price-rises"));
        }

        box = more; // the tables behind "See all the figures"
        box.appendChild(title("This month and last month"));

        // this month so far against the same days of last month
        var a = same.thisMonth;
        var b = same.lastMonth;
        var heads = now.soFar
            ? [{ head: "Measure", left: true }, { head: nowName + " so far" }, { head: beforeName + ", same days" }, { head: "Change" }]
            : [{ head: "Measure", left: true }, { head: nowName }, { head: beforeName }, { head: "Change" }];
        var perA = perNightOf(a);
        var perB = perNightOf(b);
        box.appendChild(dataTable(
            now.soFar
                ? nowName + " 1–" + Number(a.to.slice(8, 10)) + " against " + beforeName + " 1–" + Number(b.to.slice(8, 10))
                : nowName + " against " + beforeName,
            heads, [
                ["Paid to suppliers", rwf(a.bought), rwf(b.bought), changeText(a.bought, b.bought)],
                ["Stock used", rwf(a.used), rwf(b.used), changeText(a.used, b.used)],
                ["Written off", rwf(a.writtenOff), rwf(b.writtenOff), changeText(a.writtenOff, b.writtenOff)],
                ["Count differences", signedRwf(a.corrections), signedRwf(b.corrections),
                    Math.round(a.corrections) && Math.round(b.corrections) ? changeText(Math.abs(a.corrections), Math.abs(b.corrections)) : "—"],
                ["Room-nights sold", String(a.roomNights), String(b.roomNights), changeText(a.roomNights, b.roomNights)],
                ["Stock used per room-night", perA === null ? "—" : rwf(perA), perB === null ? "—" : rwf(perB),
                    perA === null || perB === null ? "—" : changeText(perA, perB)]
            ], null, "compare stack"));

        if (now.soFar) {
            box.appendChild(note(monthName(data.lastMonth) + " in full: " + rwf(before.bought) + " bought, " + rwf(before.used) + " used, " + rwf(before.writtenOff) + " thrown away."));
        }

        box.appendChild(dataTable("Each month (" + monthName(rows[0].month) + " to " + monthName(data.thisMonth) + ")",
            [{ head: "Month", left: true }, { head: "Paid to suppliers" }, { head: "Stock used" }, { head: "Written off" },
                { head: "Count differences" }, { head: "Room-nights" }, { head: "Used per room-night" }, { head: "Value in store at the end" }],
            rows.slice().reverse().map(function (m) {
                var per = perNightOf(m);
                return [monthName(m.month) + (m.soFar ? " (so far)" : ""), rwf(m.bought), rwf(m.used), rwf(m.writtenOff), signedRwf(m.corrections),
                    String(m.roomNights), per === null ? "—" : rwf(per), rwf(m.valueAtEnd)];
            }), null, "month-list stack"));

        // what was bought, by category, each month
        var categories = (data.categories || []).filter(function (c) {
            return rows.some(function (m) { return m.byCategory && m.byCategory[c]; });
        });
        if (categories.length) {
            var recent = rows.slice(-6); // six columns at most
            box.appendChild(dataTable("Paid to suppliers, by category",
                [{ head: "Category", left: true }].concat(recent.map(function (m) { return { head: shortMonth(m.month) + (m.soFar ? " (so far)" : "") }; })),
                categories.map(function (c) {
                    return [c].concat(recent.map(function (m) { return m.byCategory[c] ? rwf(m.byCategory[c]) : "—"; }));
                }),
                ["Total"].concat(recent.map(function (m) { return rwf(m.bought); })), "category-months stack"));
        }

        // prices paid: last month and this month
        if (data.prices && data.prices.length) {
            box.appendChild(dataTable("Prices paid for one: " + beforeName + " and " + nowName,
                [{ head: "Item", left: true }, { head: beforeName }, { head: nowName }, { head: "Change" }],
                data.prices.map(function (p) {
                    var one = " for one " + oneUnit(p.unit);
                    return [
                        p.itemName,
                        p.before === null ? "Not bought" : rwf(p.before) + one,
                        p.now === null ? "Not bought" : rwf(p.now) + one,
                        p.before === null || p.now === null ? "—" : { text: changeText(p.now, p.before), className: p.now > p.before ? "is-strong" : null }
                    ];
                }), null, "price-list stack"));
            box.appendChild(note("Average price paid in each month."));
        } else {
            box.appendChild(emptyNote("No purchases in " + beforeName + " or " + nowName + " yet, so there are no prices to compare."));
        }
    }

    async function loadReport() {
        if (!stock.reportFrom) setPeriod("month");
        // staff without money figures see the stock table straight away
        if (!can("stock.prices") && !stock.reportOpened) {
            $("reportMore").open = true;
            stock.reportOpened = true;
        }

        $("reportRange").textContent = "Loading…";

        var answers = await Promise.all([
            api("GET", "/admin/stock/report?from=" + stock.reportFrom + "&to=" + stock.reportTo),
            can("stock.prices") ? api("GET", "/admin/stock/months") : Promise.resolve(null)
        ]);
        var data = answers[0];
        stock.report = data;
        stock.months = answers[1];
        $("reportFrom").value = data.from;
        $("reportTo").value = data.to;

        var prices = can("stock.prices");
        $("reportRange").textContent = rangeText(data.from, data.to) + " · " + plural(data.days, "day", "days") + " · " +
            plural(data.rows.length, "item", "items");

        renderSummary(data, stock.months);
        renderMonths(stock.months);
        renderStockTables(data, prices);
        showReportView();
        renderReorder(data, prices);
        renderLosses(data, prices);
        renderCounts(data, prices);
        renderMoney(data);
    }

    /* ----- print, or save as PDF from the print window ----- */

    // a printed report shows every figure: the "See all the figures" part opens, without its button
    function openAllFigures(copy) {
        copy.querySelectorAll("details").forEach(function (d) { d.open = true; });
        copy.querySelectorAll("summary").forEach(function (n) { n.remove(); });
    }

    function signBox(label) {
        return el("div", { className: "pr-sign-box" }, [
            el("p", { className: "pr-sign-title", text: label }),
            el("p", { className: "pr-line", text: "Name" }),
            el("p", { className: "pr-line", text: "Signature" }),
            el("p", { className: "pr-line", text: "Date" })
        ]);
    }

    function buildPrint() {
        var data = stock.report;
        var old = $("printReport");
        if (old) old.remove();
        if (!data) return null;

        var copy = $("stock-report").cloneNode(true);
        copy.hidden = false;
        copy.querySelectorAll(".report-controls, .report-view, .count").forEach(function (n) { n.remove(); });
        if (!can("stock.prices")) {
            copy.querySelectorAll("#reportMoneyWrap, .print-sub").forEach(function (n) { n.remove(); });
        }
        copy.querySelectorAll("[hidden]").forEach(function (n) { n.hidden = false; });
        openAllFigures(copy);
        copy.querySelectorAll("[id]").forEach(function (n) { n.removeAttribute("id"); });
        copy.querySelectorAll("[tabindex]").forEach(function (n) { n.removeAttribute("tabindex"); });
        copy.removeAttribute("id");
        copy.className = "pr-body";

        var head = el("header", { className: "pr-head" }, [
            el("div", { className: "pr-logo" }, [el("img", { src: "images/logo/zebra-domus-logo-white.png", alt: "Zebra Domus Inn" })]),
            el("div", { className: "pr-title" }, [
                el("h1", { text: "Stock report" }),
                el("p", { text: "Zebra Domus Inn · Huye, Rwanda" })
            ]),
            el("dl", { className: "pr-meta" }, [
                el("dt", { text: "Period" }), el("dd", { text: rangeText(data.from, data.to) + " (" + plural(data.days, "day", "days") + ")" }),
                el("dt", { text: "Printed by" }), el("dd", { text: user.name + " (" + (ROLE_NAMES[user.role] || user.role) + ")" }),
                el("dt", { text: "Printed on" }), el("dd", { text: printedOn() })
            ])
        ]);

        var sign = el("footer", { className: "pr-sign" }, [signBox("Prepared by"), signBox("Checked and approved by")]);
        var page = el("div", { id: "printReport" }, [head, copy, sign]);
        document.body.appendChild(page);
        return page;
    }

    $("reportPrint").addEventListener("click", function () {
        if (!buildPrint()) return;
        window.print();
        setTimeout(function () {
            var page = $("printReport");
            if (page) page.remove();
        }, 500);
    });

    // Ctrl+P on the report prints the report too
    window.addEventListener("beforeprint", function () {
        if (stock.tab === "report" && !$("view-stock").hidden && !$("printReport")) buildPrint();
    });
    window.addEventListener("afterprint", function () {
        var page = $("printReport");
        if (page) page.remove();
    });

    /* ----- Excel: one sheet per part, with RWF formats and totals that Excel adds up ----- */

    /* The owner's "Month by month" sheet: the same figures as the screen, with formulas for totals and changes */
    function monthSheet(m, footer) {
        var X = window.ZDXlsx;
        var H = function (text) { return { v: text, s: "head" }; };
        var M = function (value) { return { v: Math.round(Number(value || 0)), s: "money" }; };
        var rows = monthsWithData(m);
        var now = m.months[m.months.length - 1];
        var nowName = monthOnly(m.thisMonth);
        var beforeName = monthOnly(m.lastMonth);
        var a = m.sameDays.thisMonth;
        var b = m.sameDays.lastMonth;
        var out = [];

        function change(row, value, before, absolute) {
            if (!Math.round(before)) return "";
            var f = absolute ? "IF(C" + row + "=0,\"\",ABS(B" + row + ")/ABS(C" + row + ")-1)" : "IF(C" + row + "=0,\"\",B" + row + "/C" + row + "-1)";
            var v = absolute ? Math.abs(value) / Math.abs(before) - 1 : value / before - 1;
            return { v: Math.round(v * 100) / 100, s: "pct", f: f };
        }

        out.push([{ v: "This month and last month", s: "subtitle" }]);
        out.push([H("Measure"), H(now.soFar ? nowName + " 1–" + Number(a.to.slice(8, 10)) + " (so far)" : nowName),
            H(now.soFar ? beforeName + " 1–" + Number(b.to.slice(8, 10)) + " (same days)" : beforeName), H("Change")]);
        [
            ["Paid to suppliers", a.bought, b.bought, true, false],
            ["Stock used", a.used, b.used, true, false],
            ["Written off", a.writtenOff, b.writtenOff, true, false],
            ["Count differences", a.corrections, b.corrections, true, true],
            ["Room-nights sold", a.roomNights, b.roomNights, false, false]
        ].forEach(function (k) {
            var row = out.length + 1;
            out.push([k[0], k[3] ? M(k[1]) : { v: k[1] }, k[3] ? M(k[2]) : { v: k[2] }, change(row, k[1], k[2], k[4])]);
        });
        var perRow = out.length + 1;
        out.push(["Stock used per room-night",
            a.roomNights ? { v: Math.round(a.used / a.roomNights), s: "money", f: "ROUND(B" + (perRow - 4) + "/B" + (perRow - 1) + ",0)" } : "—",
            b.roomNights ? { v: Math.round(b.used / b.roomNights), s: "money", f: "ROUND(C" + (perRow - 4) + "/C" + (perRow - 1) + ",0)" } : "—",
            a.roomNights && b.roomNights ? change(perRow, a.used / a.roomNights, b.used / b.roomNights) : ""]);
        if (now.soFar) out.push([{ v: "Same days of each month, so the two compare fairly.", s: "note" }]);
        out.push([]);

        // each month, oldest first
        out.push([{ v: "Each month", s: "subtitle" }]);
        out.push([H("Month"), H("Paid to suppliers"), H("Stock used"), H("Written off"), H("Count differences"), H("Room-nights"),
            H("Used per room-night"), H("Value in store at the end")]);
        var first = out.length + 1;
        rows.forEach(function (mo) {
            var row = out.length + 1;
            out.push([monthName(mo.month) + (mo.soFar ? " (so far)" : ""), M(mo.bought), M(mo.used), M(mo.writtenOff), M(mo.corrections), { v: mo.roomNights },
                mo.roomNights ? { v: Math.round(mo.used / mo.roomNights), s: "money", f: "IF(F" + row + "=0,\"\",ROUND(C" + row + "/F" + row + ",0))" } : "",
                M(mo.valueAtEnd)]);
        });
        var last = out.length;
        var sum = function (key) { return rows.reduce(function (t, mo) { return t + (mo[key] || 0); }, 0); };
        var col = function (i) { return X.column(i); };
        var totalRow = last + 1;
        out.push([{ v: "Total", s: "total" },
            { v: Math.round(sum("bought")), s: "moneyTotal", f: "SUM(" + col(1) + first + ":" + col(1) + last + ")" },
            { v: Math.round(sum("used")), s: "moneyTotal", f: "SUM(" + col(2) + first + ":" + col(2) + last + ")" },
            { v: Math.round(sum("writtenOff")), s: "moneyTotal", f: "SUM(" + col(3) + first + ":" + col(3) + last + ")" },
            { v: Math.round(sum("corrections")), s: "moneyTotal", f: "SUM(" + col(4) + first + ":" + col(4) + last + ")" },
            { v: sum("roomNights"), s: "numberTotal", f: "SUM(" + col(5) + first + ":" + col(5) + last + ")" },
            sum("roomNights") ? { v: Math.round(sum("used") / sum("roomNights")), s: "moneyTotal", f: "ROUND(C" + totalRow + "/F" + totalRow + ",0)" } : { v: "", s: "total" },
            { v: "", s: "total" }]);
        out.push([{ v: "Values use each item's last price paid. Room-nights come from confirmed bookings.", s: "note" }]);
        out.push([]);

        // paid to suppliers, by category, each month
        var categories = (m.categories || []).filter(function (c) {
            return rows.some(function (mo) { return mo.byCategory && mo.byCategory[c]; });
        });
        if (categories.length) {
            out.push([{ v: "Paid to suppliers, by category", s: "subtitle" }]);
            out.push([H("Category")].concat(rows.map(function (mo) { return H(monthName(mo.month) + (mo.soFar ? " (so far)" : "")); })));
            var cFirst = out.length + 1;
            categories.forEach(function (c) {
                out.push([c].concat(rows.map(function (mo) { return M(mo.byCategory[c] || 0); })));
            });
            var cLast = out.length;
            out.push([{ v: "Total", s: "total" }].concat(rows.map(function (mo, i) {
                return { v: Math.round(mo.bought), s: "moneyTotal", f: "SUM(" + col(i + 1) + cFirst + ":" + col(i + 1) + cLast + ")" };
            })));
            out.push([]);
        }

        // prices paid
        out.push([{ v: "Prices paid for one (average of each month's purchases)", s: "subtitle" }]);
        out.push([H("Item"), H(beforeName), H(nowName), H("Change"), H("Counted in"), H("Bought in " + beforeName), H("Bought in " + nowName)]);
        if (!(m.prices || []).length) out.push([{ v: "No purchases in " + beforeName + " or " + nowName + " yet.", s: "note" }]);
        (m.prices || []).forEach(function (p) {
            var row = out.length + 1;
            out.push([p.itemName,
                p.before === null ? "Not bought" : M(p.before),
                p.now === null ? "Not bought" : M(p.now),
                p.before === null || p.now === null ? "" : { v: Math.round((p.now / p.before - 1) * 100) / 100, s: "pct", f: "C" + row + "/B" + row + "-1" },
                p.unit, { v: p.boughtBefore || 0 }, { v: p.boughtNow || 0 }]);
        });

        return { name: "Month by month", cols: [34, 18, 18, 14, 16, 14, 16, 18], footer: footer, rows: out };
    }

    function excelSheets(data) {
        var X = window.ZDXlsx;
        var prices = can("stock.prices");
        var footer = "Zebra Domus Inn · Stock report · " + rangeText(data.from, data.to);
        var H = function (text) { return { v: text, s: "head" }; };
        var M = function (value) { return { v: Math.round(Number(value || 0)), s: "money" }; };
        var D = function (day) { return { v: X.excelDay(day), s: "date" }; };
        var sheets = [];

        // a SUM of one column, from row a to row b (1-based)
        function sumOf(col, a, b, value, style) {
            return { v: Math.round(value), s: style || "moneyTotal", f: "SUM(" + X.column(col) + a + ":" + X.column(col) + b + ")" };
        }

        /* Summary */
        var s = [
            [{ v: "Zebra Domus Inn · Stock report", s: "title" }],
            [{ v: "Huye, Rwanda", s: "note" }],
            [],
            [{ v: "Period", s: "bold" }, rangeText(data.from, data.to) + " (" + plural(data.days, "day", "days") + ")"],
            [{ v: "Downloaded by", s: "bold" }, user.name + " (" + (ROLE_NAMES[user.role] || user.role) + ")"],
            [{ v: "Downloaded on", s: "bold" }, printedOn()],
            []
        ];

        if (prices && data.totals) {
            var t = data.totals;
            var bought = boughtTotal(data);
            var start = Math.round(t.atStart);
            var lines = [Math.round(t.received), Math.round(t.used), Math.round(t.writtenOff), Math.round(t.corrections)];

            s.push([{ v: "How the store value adds up", s: "subtitle" }]);
            var r0 = s.length + 1;
            s.push(["Value in store at the start (" + longDay(data.from) + ")", M(start)]);
            s.push(["+ Received into the store", M(lines[0])]);
            s.push(["− Used (issued to departments or sold)", M(lines[1])]);
            s.push(["− Expired, damaged or lost", M(lines[2])]);
            s.push(["± Count differences", M(lines[3])]);
            s.push([{ v: "= Value in store at the end (" + longDay(data.to) + ")", s: "total" },
                { v: start + lines[0] - lines[1] - lines[2] + lines[3], s: "moneyTotal", f: "B" + r0 + "+B" + (r0 + 1) + "-B" + (r0 + 2) + "-B" + (r0 + 3) + "+B" + (r0 + 4) }]);
            s.push([{ v: "All values use each item's last price paid. Received = purchases checked in plus starting stock.", s: "note" }]);
            s.push([]);

            var p = data.previous;
            var perNight = data.roomNights ? t.used / data.roomNights : null;
            s.push([{ v: "Key figures", s: "subtitle" }]);
            s.push(p ? [H("Measure"), H("This period"), H("Period before"), H("Change")] : [H("Measure"), H("This period")]);

            var keyRows = [
                ["Paid to suppliers", bought, p && p.bought, true],
                ["Stock used", t.used, p && p.used, true],
                ["Written off", t.writtenOff, p && p.writtenOff, true],
                ["Count differences", t.corrections, p && p.corrections, true],
                ["Value in store at the end", t.remaining, null, true],
                ["Room-nights sold", data.roomNights, p && p.roomNights, false],
                ["Stock used per room-night", perNight, p ? (p.roomNights ? p.used / p.roomNights : null) : null, true]
            ];
            keyRows.forEach(function (k) {
                var row = s.length + 1;
                var cell = function (value) {
                    if (value === null || value === undefined) return "";
                    return k[3] ? M(value) : { v: value };
                };
                var line = [k[0], cell(k[1])];
                if (p) {
                    line.push(k[0] === "Value in store at the end" ? "" : cell(k[2]));
                    var now = Math.round(Number(k[1] || 0));
                    var before = Math.round(Number(k[2] || 0));
                    line.push(before && k[1] !== null && k[0] !== "Value in store at the end"
                        ? {
                            v: Math.round(((Math.abs(now) - Math.abs(before)) / Math.abs(before)) * 100) / 100,
                            s: "pct",
                            f: "IF(C" + row + "=0,\"\",ABS(B" + row + ")/ABS(C" + row + ")-1)"
                        }
                        : "");
                }
                s.push(line);
            });
            if (p) s.push([{ v: "Period before: " + rangeText(p.from, p.to), s: "note" }]);
        } else {
            s.push([{ v: "In this period", s: "subtitle" }]);
            s.push([H("Measure"), H("Number")]);
            s.push(["Items", { v: data.rows.length }]);
            s.push(["Write-offs (expired, damaged, lost)", { v: (data.losses || []).length }]);
            s.push(["Count differences", { v: (data.counts || []).length }]);
            s.push(["Items running low today", { v: (data.reorder || []).length }]);
        }
        sheets.push({ name: "Summary", cols: [52, 22, 18, 12], rows: s, footer: footer });
        if (prices && stock.months) sheets.push(monthSheet(stock.months, "Zebra Domus Inn · Stock report · Month by month"));

        /* Items */
        var itemHead = ["Category", "Item", "Counted in", "At start", "Received", "Used", "Expired / damaged", "Count differences", "Remaining", "Warn at"];
        if (prices) itemHead.push("Price for one (RWF)", "Value at start", "Value received", "Value used", "Value written off", "Value of count differences", "Value remaining");
        var items = [itemHead.map(H)];
        data.rows.forEach(function (r) {
            var line = [r.category, r.name + (r.active ? "" : " (archived)"), r.unit, { v: r.atStart }, { v: r.received }, { v: r.used },
                { v: r.writtenOff || 0 }, { v: r.corrections }, { v: r.remaining }, { v: r.lowStockAt || 0 }];
            if (prices) line.push(M(r.unitCost), M(r.atStartValue), M(r.receivedValue), M(r.usedValue), M(r.writtenOffValue), M(r.correctionsValue), M(r.remainingValue));
            items.push(line);
        });
        if (prices && data.rows.length && data.totals) {
            var last = items.length;
            var tt = data.totals;
            var totalLine = [{ v: "Total", s: "total" }, { v: "", s: "total" }, { v: "", s: "total" }];
            for (var i = 3; i < 11; i += 1) totalLine.push({ v: "", s: "total" });
            totalLine.push(sumOf(11, 2, last, tt.atStart), sumOf(12, 2, last, tt.received), sumOf(13, 2, last, tt.used),
                sumOf(14, 2, last, tt.writtenOff), sumOf(15, 2, last, tt.corrections), sumOf(16, 2, last, tt.remaining));
            items.push(totalLine);
        }
        sheets.push({
            name: "Items", freeze: 1, landscape: true, footer: footer,
            cols: [18, 26, 12, 10, 10, 10, 12, 12, 11, 9].concat(prices ? [12, 14, 14, 13, 14, 15, 15] : []),
            rows: items
        });

        /* Running low */
        var lowHead = ["Item", "Category", "Counted in", "In stock", "Warn at", "Used in last " + data.reorderDays + " days", "On its way", "Suggested to buy"];
        if (prices) lowHead.push("Price for one (RWF)", "Estimated cost");
        var low = [lowHead.map(H)];
        (data.reorder || []).forEach(function (r) {
            var line = [r.name, r.category, r.unit, { v: r.quantity }, { v: r.lowStockAt }, { v: r.usedLately }, { v: r.onOrder }, { v: r.buy, s: "bold" }];
            if (prices) line.push(M(r.unitCost), M(r.cost));
            low.push(line);
        });
        if (!(data.reorder || []).length) low.push(["Nothing is running low right now."]);
        else if (prices) {
            var lowCost = data.reorder.reduce(function (sum, r) { return sum + (r.cost || 0); }, 0);
            low.push([{ v: "Total", s: "total" }, "", "", "", "", "", "", "", "", sumOf(9, 2, low.length, lowCost)]);
        }
        low.push([], [{ v: reorderRule(data), s: "note" }]);
        sheets.push({ name: "Running low", freeze: 1, landscape: true, footer: footer, cols: [26, 18, 12, 10, 10, 14, 11, 14, 14, 14], rows: low });

        /* Write-offs */
        var lossHead = ["Day", "Item", "Amount", "Counted in", "Why", "Note", "By"];
        if (prices) lossHead.push("Value (RWF)");
        var losses = [lossHead.map(H)];
        (data.losses || []).forEach(function (l) {
            var line = [D(l.day), l.itemName, { v: l.quantity }, l.unit, l.reasonText, l.note || "", l.userName || ""];
            if (prices) line.push(M(l.value));
            losses.push(line);
        });
        if (!(data.losses || []).length) losses.push(["Nothing was written off in this period."]);
        else if (prices) {
            var lossSum = data.losses.reduce(function (sum, l) { return sum + (l.value || 0); }, 0);
            losses.push([{ v: "Total", s: "total" }, "", "", "", "", "", "", sumOf(7, 2, losses.length, lossSum)]);
        }
        sheets.push({ name: "Write-offs", freeze: 1, landscape: true, footer: footer, cols: [13, 24, 9, 11, 18, 34, 18, 13], rows: losses });

        /* Count differences */
        var countHead = ["Day", "Item", "Counted in", "Record said", "Counted", "Difference", "Note", "Recorded by"];
        if (prices) countHead.push("Value (RWF)");
        var counts = [countHead.map(H)];
        (data.counts || []).forEach(function (c) {
            var line = [D(c.day), c.itemName, c.unit, { v: c.recorded }, { v: c.counted }, { v: c.change, s: "bold" }, c.note || "", c.userName || ""];
            if (prices) line.push(M(c.value));
            counts.push(line);
        });
        if (!(data.counts || []).length) counts.push(["Every count in this period matched the record."]);
        else if (prices) {
            var countSum = data.counts.reduce(function (sum, c) { return sum + (c.value || 0); }, 0);
            counts.push([{ v: "Total", s: "total" }, "", "", "", "", "", "", "", sumOf(8, 2, counts.length, countSum)]);
        }
        if (data.countsWaiting) counts.push([], [{ v: plural(data.countsWaiting, "count is", "counts are") + " waiting for approval and not in these figures yet.", s: "note" }]);
        sheets.push({ name: "Count differences", freeze: 1, landscape: true, footer: footer, cols: [13, 24, 11, 12, 10, 11, 38, 18, 13], rows: counts });

        if (!prices || !data.departments) return sheets;

        /* Spending */
        var sp = [];
        var b = data.budget;
        sp.push([{ v: "Budget and spending: " + monthsText(b && b.months), s: "subtitle" }]);
        if (b && b.hasBudget) {
            sp.push([H("Category"), H("Budget"), H("Spent"), H("Left")]);
            var first = sp.length + 1;
            var budgetRows = b.rows.filter(function (r) { return r.budget !== null || r.spent; });
            budgetRows.forEach(function (r) {
                var row = sp.length + 1;
                sp.push([r.category, r.budget === null ? "Not set" : M(r.budget), M(r.spent),
                    r.budget === null ? "" : { v: r.budget - r.spent, s: "money", f: "B" + row + "-C" + row }]);
            });
            var lastRow = sp.length;
            var bSum = budgetRows.reduce(function (sum, r) { return sum + (r.budget || 0); }, 0);
            var sSum = budgetRows.reduce(function (sum, r) { return sum + r.spent; }, 0);
            sp.push([{ v: "Total", s: "total" }, sumOf(1, first, lastRow, bSum), sumOf(2, first, lastRow, sSum),
                { v: bSum - sSum, s: "moneyTotal", f: "B" + (lastRow + 1) + "-C" + (lastRow + 1) }]);
            sp.push([{ v: "Budgets are for whole months, so this can include purchases outside the report dates. A negative Left means over budget.", s: "note" }]);
        } else {
            sp.push([{ v: "No budget is set for these months.", s: "note" }]);
        }
        sp.push([]);

        sp.push([{ v: "Bought, by category", s: "subtitle" }], [H("Category"), H("Spent")]);
        var catFirst = sp.length + 1;
        var spentRows = data.spent.filter(function (r) { return r.spent; });
        spentRows.forEach(function (r) { sp.push([r.category, M(r.spent)]); });
        sp.push([{ v: "Total", s: "total" }, spentRows.length ? sumOf(1, catFirst, sp.length, boughtTotal(data)) : M(0)]);
        sp.push([]);

        sp.push([{ v: "Bought, by supplier", s: "subtitle" }], [H("Supplier"), H("Purchases"), H("Spent")]);
        var supFirst = sp.length + 1;
        (data.suppliers || []).forEach(function (r) { sp.push([r.supplier, { v: r.purchases }, M(r.spent)]); });
        var supSum = (data.suppliers || []).reduce(function (sum, r) { return sum + r.spent; }, 0);
        var supCount = (data.suppliers || []).reduce(function (sum, r) { return sum + r.purchases; }, 0);
        sp.push([{ v: "Total", s: "total" },
            (data.suppliers || []).length ? sumOf(1, supFirst, sp.length, supCount, "numberTotal") : { v: 0, s: "numberTotal" },
            (data.suppliers || []).length ? sumOf(2, supFirst, sp.length, supSum) : M(0)]);
        sheets.push({ name: "Spending", cols: [30, 16, 16, 16], footer: footer, rows: sp });

        /* Where the stock went */
        var use = [];
        use.push([{ v: "Issued to departments, and sold", s: "subtitle" }], [H("Department"), H("Times issued"), H("Value")]);
        var depFirst = use.length + 1;
        var deps = data.departments.filter(function (d) { return d.issues; });
        deps.forEach(function (d) { use.push([d.department, { v: d.issues }, M(d.value)]); });
        use.push([{ v: "Total", s: "total" },
            deps.length ? sumOf(1, depFirst, use.length, deps.reduce(function (sum, d) { return sum + d.issues; }, 0), "numberTotal") : { v: 0, s: "numberTotal" },
            deps.length ? sumOf(2, depFirst, use.length, deps.reduce(function (sum, d) { return sum + d.value; }, 0)) : M(0)]);
        use.push([]);

        var nights = data.roomNights || 0;
        use.push([{ v: "Stock used per room-night sold (" + plural(nights, "room-night", "room-nights") + ", confirmed bookings)", s: "subtitle" }]);
        use.push([H("Category"), H("Used"), H("Per room-night")]);
        var nightsRow = null;
        var usedFirst = use.length + 1;
        var usedRows = (data.usedByCategory || []).filter(function (r) { return r.used; });
        usedRows.forEach(function (r) {
            var row = use.length + 1;
            use.push([r.category, M(r.used), nights ? { v: Math.round(r.used / nights), s: "money", f: "ROUND(B" + row + "/" + nights + ",0)" } : "—"]);
        });
        var usedSum = usedRows.reduce(function (sum, r) { return sum + r.used; }, 0);
        nightsRow = use.length + 1;
        use.push([{ v: "Total", s: "total" }, usedRows.length ? sumOf(1, usedFirst, use.length, usedSum) : M(0),
            nights ? { v: Math.round(usedSum / nights), s: "moneyTotal", f: "ROUND(B" + nightsRow + "/" + nights + ",0)" } : { v: "—", s: "total" }]);
        if (!nights) use.push([{ v: "There were no confirmed room-nights in this period.", s: "note" }]);
        sheets.push({ name: "Where it went", cols: [34, 16, 16], footer: footer, rows: use });

        return sheets;
    }

    $("reportDownload").addEventListener("click", function () {
        var data = stock.report;
        if (!data || !window.ZDXlsx) return;
        window.ZDXlsx.download("zebra-domus-stock-report-" + data.from + "-to-" + data.to + ".xlsx", excelSheets(data));
    });

    /* A file Excel opens: comma separated, with the BOM so letters like é show correctly. */
    function csvCell(value) {
        if (typeof value === "number") return String(value);
        var textValue = String(value === undefined || value === null ? "" : value);
        if (/^[=+\-@\t\r]/.test(textValue)) textValue = "'" + textValue; // never run as a formula
        return /[",\r\n]/.test(textValue) ? "\"" + textValue.replace(/"/g, "\"\"") + "\"" : textValue;
    }

    function downloadCsv(lines, fileName) {
        var csv = "﻿" + lines.map(function (line) {
            return line.map(csvCell).join(",");
        }).join("\r\n");

        var link = el("a", {
            href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })),
            download: fileName
        });
        document.body.appendChild(link);
        link.click();
        setTimeout(function () {
            URL.revokeObjectURL(link.href);
            link.remove();
        }, 1000);
    }

    /* ----- Audit log (owner) -----
       Choose a period (Today, Last 7 days, This month, Last month, Everything, or any two dates).
       For that period: the money (paid to suppliers, stock used, written off, count differences),
       how many changes, sign-ins and security alerts, and who did what. Then every change,
       grouped by day (the date once, then the time of each change). */

    var AUDIT_AREA_NAMES = {
        "sign-in": "Sign-in",
        bookings: "Bookings",
        events: "Events",
        rooms: "Rooms",
        users: "Users",
        stock: "Stock",
        purchases: "Purchases",
        requests: "Requests",
        budget: "Budget",
        debts: "Debts",
        sales: "Sales",
        expenses: "Expenses",
        money: "Money"
    };

    stock.auditPeriod = "month";
    stock.auditFrom = "";
    stock.auditTo = "";
    stock.auditDay = "";

    function setAuditPeriod(kind) {
        var today = kigaliToday();
        var first = today.slice(0, 8) + "01";
        stock.auditPeriod = kind;

        if (kind === "today") {
            stock.auditFrom = today;
            stock.auditTo = today;
        } else if (kind === "week") {
            stock.auditFrom = addDays(today, -6);
            stock.auditTo = today;
        } else if (kind === "last-month") {
            var lastDay = addDays(first, -1);
            stock.auditFrom = lastDay.slice(0, 8) + "01";
            stock.auditTo = lastDay;
        } else if (kind === "all") {
            stock.auditFrom = "";
            stock.auditTo = today;
        } else {
            stock.auditPeriod = kind === "dates" ? "dates" : "month";
            if (kind !== "dates") {
                stock.auditFrom = first;
                stock.auditTo = today;
            }
        }

        $("auditFrom").value = stock.auditFrom;
        $("auditTo").value = stock.auditTo;
        document.querySelectorAll("[data-audit-period]").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.getAttribute("data-audit-period") === stock.auditPeriod));
        });
    }

    function auditPeriodText() {
        if (!stock.auditFrom) return "Everything up to " + longDay(stock.auditTo);
        return stock.auditFrom === stock.auditTo ? longDay(stock.auditFrom) : rangeText(stock.auditFrom, stock.auditTo);
    }

    function auditPeriodParams() {
        var params = [];
        if (stock.auditFrom) params.push("from=" + stock.auditFrom);
        if (stock.auditTo) params.push("to=" + stock.auditTo);
        return params;
    }

    // the Rwanda date of a moment, as "YYYY-MM-DD"
    function kigaliDayOf(iso) {
        try {
            return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
        } catch (error) {
            return String(iso).slice(0, 10);
        }
    }

    function areasText(areas) {
        return Object.keys(areas)
            .sort(function (a, b) { return areas[b] - areas[a]; })
            .map(function (area) { return (AUDIT_AREA_NAMES[area] || area) + " " + areas[area]; })
            .join(", ") || "Only signed in";
    }

    function renderAuditSummary(summary, report) {
        var box = $("auditSummary");
        box.textContent = "";

        box.appendChild(el("h2", { className: "section-title" }, [
            document.createTextNode("In this period"),
            el("span", { className: "audit-range", text: auditPeriodText() })
        ]));

        // the money
        if (report && report.totals) {
            var t = report.totals;
            var purchases = (report.suppliers || []).reduce(function (n, s) { return n + s.purchases; }, 0);
            box.appendChild(el("div", { className: "stats money-stats audit-money" }, [
                moneyStat(boughtTotal(report), "Paid to suppliers", plural(purchases, "purchase", "purchases")),
                moneyStat(t.used, "Stock used", "Issued to departments or sold"),
                moneyStat(t.writtenOff, "Written off", "Expired, damaged or lost"),
                moneyStat(t.corrections, "Count differences", t.corrections < 0 ? "Missing at counts" : t.corrections > 0 ? "Found at counts" : "Counts matched the record", true)
            ]));
        }

        // how busy, and anything worrying
        box.appendChild(el("div", { className: "stats audit-counts" }, [
            staticStat(summary.changes, "Changes made", plural(summary.byPerson.filter(function (p) { return p.changes; }).length, "person", "people")),
            staticStat(summary.signIns, "Sign-ins", "To the dashboard"),
            el("div", { className: "stat is-static" + (summary.securityAlerts ? " is-alert" : "") }, [
                el("span", { className: "stat-number", text: String(summary.securityAlerts) }),
                el("span", { className: "stat-label", text: "Security alerts" }),
                el("span", { className: "stat-note", text: summary.securityAlerts ? "Wrong passwords or codes: check below" : "None" })
            ])
        ]));

        // who did what
        if (summary.byPerson.length) {
            box.appendChild(dataTable("Who did what",
                [{ head: "Person", left: true }, { head: "Role", left: true }, { head: "Changes" }, { head: "Sign-ins" }, { head: "What they changed", left: true }],
                summary.byPerson.map(function (p) {
                    return [p.name, ROLE_NAMES[p.role] || p.role || "—", String(p.changes), String(p.signIns), areasText(p.areas)];
                }), null, "audit-people stack"));
        }

        if (report && report.totals) {
            box.appendChild(note("Money uses each item's last price paid, as in the Report tab. Open the Report tab for the same period to see it item by item."));
        }
    }

    function auditDayHeading(day, count) {
        return el("h3", { className: "audit-day" }, [
            el("span", { text: formatDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) })
        ]);
    }

    function auditRow(entry) {
        return el("article", { className: "audit-row" }, [
            el("p", { className: "audit-when", text: clock(new Date(entry.createdAt)) }),
            el("div", {}, [
                el("p", { className: "audit-what", text: entry.action }),
                el("p", {
                    className: "stock-meta",
                    text: (entry.userName || "Someone") + (entry.role ? " (" + (ROLE_NAMES[entry.role] || entry.role) + ")" : "") + " · " + (AUDIT_AREA_NAMES[entry.area] || entry.area)
                })
            ])
        ]);
    }

    function auditListParams() {
        var params = auditPeriodParams();
        if (stock.auditArea) params.push("area=" + encodeURIComponent(stock.auditArea));
        if (stock.auditQ) params.push("q=" + encodeURIComponent(stock.auditQ));
        return params;
    }

    async function loadAuditList(more) {
        var list = $("auditList");
        var params = auditListParams();
        if (more && stock.auditBefore) params.push("before=" + encodeURIComponent(stock.auditBefore));

        if (!more) {
            stock.auditEntries = [];
            stock.auditDay = "";
            placeholder(list, "Loading the audit log…");
        }

        var data = await api("GET", "/admin/audit?" + params.join("&"));

        if (!more) list.textContent = "";
        if (!data.entries.length && !more) {
            list.appendChild(el("p", { className: "empty", text: stock.auditQ || stock.auditArea ? "Nothing found for this search in this period." : "Nothing happened in this period." }));
        }

        data.entries.forEach(function (entry) {
            var day = kigaliDayOf(entry.createdAt);
            if (day !== stock.auditDay) {
                stock.auditDay = day;
                list.appendChild(auditDayHeading(day));
            }
            stock.auditEntries.push(entry);
            list.appendChild(auditRow(entry));
        });

        var last = data.entries[data.entries.length - 1];
        stock.auditBefore = last ? last.createdAt : "";
        $("moreAudit").hidden = data.entries.length < 100;
    }

    async function loadAuditSummary() {
        var box = $("auditSummary");
        placeholder(box, "Adding up the period…");
        var answers = await Promise.all([
            api("GET", "/admin/audit/summary?" + auditPeriodParams().join("&")),
            can("stock.prices")
                ? api("GET", "/admin/stock/report?from=" + (stock.auditFrom || "all") + "&to=" + stock.auditTo).catch(function () { return null; })
                : Promise.resolve(null)
        ]);
        renderAuditSummary(answers[0], answers[1]);
    }

    async function loadAudit(more) {
        if (!stock.auditTo) setAuditPeriod(stock.auditPeriod || "month");
        if (more) return loadAuditList(true);
        await Promise.all([loadAuditSummary(), loadAuditList(false)]);
    }

    document.querySelectorAll("[data-audit-period]").forEach(function (b) {
        b.addEventListener("click", function () {
            setAuditPeriod(b.getAttribute("data-audit-period"));
            loadAudit(false).catch(showLoadError);
        });
    });

    ["auditFrom", "auditTo"].forEach(function (id) {
        $(id).addEventListener("change", function () {
            var from = $("auditFrom").value;
            var to = $("auditTo").value;
            if (!to) return;
            if (from && to < from) {
                toast("The end date can't be before the start date.");
                return;
            }
            stock.auditFrom = from;
            stock.auditTo = to;
            setAuditPeriod("dates");
            loadAudit(false).catch(showLoadError);
        });
    });

    var auditTimer = null;

    $("auditArea").addEventListener("change", function () {
        stock.auditArea = this.value;
        loadAuditList(false).catch(showLoadError);
    });

    $("auditSearch").addEventListener("input", function () {
        var box = this;
        clearTimeout(auditTimer);
        auditTimer = setTimeout(function () {
            stock.auditQ = box.value.trim();
            loadAuditList(false).catch(showLoadError);
        }, 350);
    });

    $("moreAudit").addEventListener("click", function () {
        loadAudit(true).catch(showLoadError);
    });

    // the whole period (with the area and search chosen), not only what is on the screen
    $("auditDownload").addEventListener("click", async function () {
        var button = this;
        button.disabled = true;
        try {
            var params = auditListParams();
            if (!stock.auditFrom) params.push("from=2000-01-01");
            params.push("all=1");
            var data = await api("GET", "/admin/audit?" + params.join("&"));
            var lines = [["Date", "Time", "Who", "Role", "Area", "What"]].concat(data.entries.map(function (entry) {
                return [kigaliDayOf(entry.createdAt), clock(new Date(entry.createdAt)), entry.userName,
                    ROLE_NAMES[entry.role] || entry.role, AUDIT_AREA_NAMES[entry.area] || entry.area, entry.action];
            }));
            downloadCsv(lines, "zebra-domus-audit-" + (stock.auditFrom || "start") + "-to-" + stock.auditTo + ".csv");
        } catch (error) {
            showLoadError(error);
        } finally {
            button.disabled = false;
        }
    });

    /* ----- Loading the Stock section ----- */

    async function loadStock(quiet) {
        var staffOnly = !can("stock.view");

        $("stockHeading").textContent = staffOnly ? "Supplies" : "Stock";
        $("stockIntro").textContent = staffOnly
            ? "Ask for what your department needs. The manager issues it; then confirm you received it."
            : "What came into the store, what was used and what remains.";

        if (!stock.tab || !stockTabAllowed(stock.tab)) stock.tab = defaultStockTab();

        if (!staffOnly) {
            if (!quiet) {
                $("stockStats").textContent = "";
                if (stock.tab === "items") placeholder($("stockList"), "Loading stock…");
            }

            var data = await api("GET", "/admin/stock/items" + (stock.archived ? "?archived=1" : ""));
            var before = {};
            stock.items.forEach(function (item) {
                before[item._id] = item.quantity;
            });

            // highlight remaining numbers someone else changed since the last look
            stock.changed = {};
            if (quiet) {
                data.items.forEach(function (item) {
                    if (before[item._id] !== undefined && before[item._id] !== item.quantity) stock.changed[item._id] = true;
                });
            }

            stock.items = data.items;
            stock.updatedAt = new Date();
            stock.categories = data.categories;
            stock.departments = data.departments;
            if (data.units) stock.units = data.units;
            if (data.lossReasons) stock.lossReasons = data.lossReasons;
            stock.summary = data.summary;
            stock.counts = can("stock.approve") && data.summary.countsWaiting
                ? (await api("GET", "/admin/stock/counts")).counts
                : [];

            fillCategorySelect();
            renderStockStats();
            renderStockAlert();
        } else {
            $("stockAlert").hidden = true;
        }

        showStockTab(stock.tab);
        await loadStockTab(stock.tab, quiet);
    }

    /* ---------- Start ---------- */

    async function start() {
        if (!getToken()) {
            showSignin(takeSignoutNote());
            return;
        }

        var last = savedActive();
        if (last && Date.now() - last >= IDLE_LIMIT_MS) {
            signOut("You were signed out because this screen wasn't used for " + IDLE_MINUTES + " minutes. Please sign in again.");
            return;
        }
        lastActive = last || Date.now();

        try {
            var data = await api("GET", "/admin/me");
            showApp(data.user);
        } catch (error) {
            // a 401 has already sent the person back to sign in
            if (error.status !== 401) showSignin(error.message);
        }
    }

    start();
})();
