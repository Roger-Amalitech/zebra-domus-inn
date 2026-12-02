/* Zebra Domus Inn: the booking page (book.html).
   Guests arrive from "Check availability", "Book Your Stay", "Book now" or "Book this room".
   This script:
   - fills in what they already chose, from the address: ?room=…&in=YYYY-MM-DD&out=YYYY-MM-DD&guests=N
   - shows the rooms as cards to choose from (the hidden #roomType list that script.js uses
     for the price and the booking is kept in step)
   - shows the chosen room's photo and stay beside the total
   - asks the booking server which rooms are free for the chosen dates, marks booked
     rooms and points the guest to the rooms still free
   - makes "Back to the inn" return to exactly where the guest was
   - after booking, shows how to pay: the inn's MoMo Pay code, Airtel Money or bank account,
     with the amount and the booking reference (window.ZDHowToPay.show, called by script.js);
     when the inn takes payments online (Paypack), "Pay now" sends the prompt to the guest's phone
     and waits until the payment is done.
   Prices, the total and sending the booking are still done by script.js. */
(function () {
    "use strict";

    var TEXT = {
        en: {
            back: "Back to the inn", backHome: "Back to Zebra Domus",
            yourStay: "Your stay", chooseRoom: "Choose your room", yourDetails: "Your details",
            upTo: function (n) { return "Up to " + n + (n === 1 ? " guest" : " guests"); },
            perNight: "per night",
            total: function (amount, n) { return amount + " for " + n + (n === 1 ? " night" : " nights"); },
            nightsGuests: function (n, g) { return n + (n === 1 ? " night" : " nights") + " · " + g + (g === 1 ? " guest" : " guests"); },
            tooSmall: function (n) { return "Fits up to " + n + (n === 1 ? " guest" : " guests"); },
            addDates: "Add your dates to see the total",
            free: "Free for your dates",
            left: function (n) { return n === 1 ? "Only 1 left for your dates" : "Only " + n + " left for your dates"; },
            booked: "Booked for your dates",
            taken: function (name) { return "The " + name + " is booked for your dates."; },
            stillFree: function (names) { return "Still free: " + names + "."; },
            noneFit: function (g) { return "No free room fits " + g + (g === 1 ? " guest" : " guests") + " on these dates. Please try other dates."; },
            allBooked: "All rooms are booked for these dates. Please choose other dates.",
            payTitle: "How to pay",
            payMomo: "Pay with MoMo Pay. We confirm your booking when the money arrives.",
            payAirtel: "Pay with Airtel Money. We confirm your booking when the money arrives.",
            payCard: "Card payment online is not available yet. Pay by bank transfer, or by card or cash at reception when you arrive.",
            payCardNoBank: "Card payment online is not available yet. Pay by card or cash at reception when you arrive.",
            payLater: "We will call or message you with how to pay. You can also pay at reception when you arrive.",
            momoCode: "MoMo Pay code", airtelCode: "Airtel Money", nameShown: "Name on your phone",
            amount: "Amount", reference: "Your reference",
            bank: "Bank", accountName: "Account name", accountNumber: "Account number",
            dial: "Dial {dial}.",
            openMomo: "Open MoMo (MTN) on your phone and choose MoMo Pay.",
            openAirtel: "Open Airtel Money on your phone and choose to pay.",
            enterCode: "Enter the code and the amount above.",
            checkName: "Check the name, then confirm with your PIN.",
            bankRef: "Write your reference with the transfer.",
            keep: "Keep the payment SMS and your reference.",
            copy: "Copy", copied: "Copied",
            payNowLead: "Pay now from your phone. You will get a message asking for your PIN.",
            payPhone: "Phone number that pays",
            payButton: function (a) { return "Pay " + a; },
            paySending: "Sending…",
            payWaiting: function (a) { return "Check your phone and enter your PIN to pay " + a + "."; },
            payDone: function (a) { return "Paid. Thank you! We received " + a + "."; },
            payFailed: "The payment did not go through. Check the number and your balance, then try again.",
            paySlow: "Not received yet. If you entered your PIN, it will show here soon. If not, try again.",
            payPhoneBad: "Write an MTN or Airtel number, like 078 123 4567.",
            payAlready: "This booking is already paid.",
            payTooMany: "Too many tries. Please wait a while, or use the details below.",
            payError: "The payment could not start. Try again in a minute, or use the details below.",
            orBelow: "Or pay with these details"
        },
        rw: {
            back: "Subira ku icumbi", backHome: "Subira kuri Zebra Domus",
            yourStay: "Amakuru y'urugendo rwawe", chooseRoom: "Hitamo icyumba", yourDetails: "Amakuru yawe",
            upTo: function (n) { return n === 1 ? "Umushyitsi 1 gusa" : "Kugeza ku bashyitsi " + n; },
            perNight: "ku ijoro",
            total: function (amount, n) { return amount + " · " + (n === 1 ? "ijoro 1" : "amajoro " + n); },
            nightsGuests: function (n, g) { return (n === 1 ? "ijoro 1" : "amajoro " + n) + " · " + (g === 1 ? "umushyitsi 1" : "abashyitsi " + g); },
            tooSmall: function (n) { return n === 1 ? "Cyakira umushyitsi 1 gusa" : "Cyakira abashyitsi " + n + " gusa"; },
            addDates: "Hitamo amatariki urebe igiteranyo",
            free: "Kirahari kuri ayo matariki",
            left: function (n) { return "Hasigaye " + n + " gusa kuri ayo matariki"; },
            booked: "Cyafashwe kuri ayo matariki",
            taken: function (name) { return name + " cyafashwe kuri ayo matariki."; },
            stillFree: function (names) { return "Ibikiri ubusa: " + names + "."; },
            noneFit: function (g) { return "Nta cyumba kiri ubusa cyakira " + (g === 1 ? "umushyitsi 1" : "abashyitsi " + g) + " kuri ayo matariki. Gerageza andi matariki."; },
            allBooked: "Ibyumba byose byafashwe kuri ayo matariki. Hitamo andi matariki.",
            payTitle: "Uko wishyura",
            payMomo: "Ishyura ukoresheje MoMo Pay. Tuzemeza icyumba cyawe amafaranga amaze kutugeraho.",
            payAirtel: "Ishyura ukoresheje Airtel Money. Tuzemeza icyumba cyawe amafaranga amaze kutugeraho.",
            payCard: "Kwishyura n'ikarita kuri internet ntibirashoboka. Ishyura unyuze kuri banki, cyangwa wishyure n'ikarita cyangwa amafaranga mu ntoki ugeze ku icumbi.",
            payCardNoBank: "Kwishyura n'ikarita kuri internet ntibirashoboka. Ishyura n'ikarita cyangwa amafaranga mu ntoki ugeze ku icumbi.",
            payLater: "Tuzaguhamagara cyangwa tukwandikire tukubwire uko wishyura. Ushobora no kwishyura ugeze ku icumbi.",
            momoCode: "Kode ya MoMo Pay", airtelCode: "Airtel Money", nameShown: "Izina rigaragara kuri telefone",
            amount: "Amafaranga", reference: "Nimero yawe",
            bank: "Banki", accountName: "Izina rya konti", accountNumber: "Nimero ya konti",
            dial: "Kanda {dial}.",
            openMomo: "Fungura MoMo (MTN) kuri telefone yawe uhitemo MoMo Pay.",
            openAirtel: "Fungura Airtel Money kuri telefone yawe uhitemo kwishyura.",
            enterCode: "Andika kode n'amafaranga biri hejuru.",
            checkName: "Reba ko izina ari ryo, hanyuma wemeze ukoresheje PIN yawe.",
            bankRef: "Andika nimero yawe mu bisobanuro by'ihererekanya.",
            keep: "Bika SMS yo kwishyura na nimero yawe.",
            copy: "Koporora", copied: "Byakoporowe",
            payNowLead: "Ishyura nonaha ukoresheje telefone yawe. Uzabona ubutumwa bugusaba PIN yawe.",
            payPhone: "Nimero ya telefone yishyura",
            payButton: function (a) { return "Ishyura " + a; },
            paySending: "Birimo koherezwa…",
            payWaiting: function (a) { return "Reba kuri telefone yawe wandike PIN yawe kugira ngo wishyure " + a + "."; },
            payDone: function (a) { return "Wishyuye. Murakoze! Twakiriye " + a + "."; },
            payFailed: "Kwishyura ntibyakunze. Reba nimero n'amafaranga ufite, wongere ugerageze.",
            paySlow: "Ntibiratugeraho. Niba wanditse PIN yawe, biragaragara hano vuba. Bitabaye ibyo, ongera ugerageze.",
            payPhoneBad: "Andika nimero ya MTN cyangwa Airtel, nka 078 123 4567.",
            payAlready: "Iyi rezervasiyo yamaze kwishyurwa.",
            payTooMany: "Wagerageje inshuro nyinshi. Tegereza gato, cyangwa ukoreshe ibiri hepfo.",
            payError: "Kwishyura ntibyatangiye. Ongera ugerageze nyuma y'umunota, cyangwa ukoreshe ibiri hepfo.",
            orBelow: "Cyangwa wishyure ukoresheje ibi"
        },
        fr: {
            back: "Retour à l'auberge", backHome: "Retour à Zebra Domus",
            yourStay: "Votre séjour", chooseRoom: "Choisissez votre chambre", yourDetails: "Vos coordonnées",
            upTo: function (n) { return "Jusqu'à " + n + (n === 1 ? " voyageur" : " voyageurs"); },
            perNight: "par nuit",
            total: function (amount, n) { return amount + " pour " + n + (n === 1 ? " nuit" : " nuits"); },
            nightsGuests: function (n, g) { return n + (n === 1 ? " nuit" : " nuits") + " · " + g + (g === 1 ? " voyageur" : " voyageurs"); },
            tooSmall: function (n) { return "Jusqu'à " + n + (n === 1 ? " voyageur" : " voyageurs") + " seulement"; },
            addDates: "Ajoutez vos dates pour voir le total",
            free: "Disponible à vos dates",
            left: function (n) { return n === 1 ? "Plus qu'une seule à vos dates" : "Plus que " + n + " à vos dates"; },
            booked: "Déjà réservée à vos dates",
            taken: function (name) { return name + " : déjà réservée à vos dates."; },
            stillFree: function (names) { return "Encore disponibles : " + names + "."; },
            noneFit: function (g) { return "Aucune chambre libre pour " + g + (g === 1 ? " voyageur" : " voyageurs") + " à ces dates. Essayez d'autres dates."; },
            allBooked: "Toutes les chambres sont réservées à ces dates. Choisissez d'autres dates.",
            payTitle: "Comment payer",
            payMomo: "Payez avec MoMo Pay. Nous confirmons votre réservation dès réception du paiement.",
            payAirtel: "Payez avec Airtel Money. Nous confirmons votre réservation dès réception du paiement.",
            payCard: "Le paiement par carte en ligne n'est pas encore disponible. Payez par virement bancaire, ou par carte ou en espèces à la réception à votre arrivée.",
            payCardNoBank: "Le paiement par carte en ligne n'est pas encore disponible. Payez par carte ou en espèces à la réception à votre arrivée.",
            payLater: "Nous vous appellerons ou vous écrirons pour le paiement. Vous pouvez aussi payer à la réception à votre arrivée.",
            momoCode: "Code MoMo Pay", airtelCode: "Airtel Money", nameShown: "Nom affiché sur votre téléphone",
            amount: "Montant", reference: "Votre référence",
            bank: "Banque", accountName: "Titulaire du compte", accountNumber: "Numéro de compte",
            dial: "Composez {dial}.",
            openMomo: "Ouvrez MoMo (MTN) sur votre téléphone et choisissez MoMo Pay.",
            openAirtel: "Ouvrez Airtel Money sur votre téléphone et choisissez Payer.",
            enterCode: "Saisissez le code et le montant ci-dessus.",
            checkName: "Vérifiez le nom, puis confirmez avec votre code PIN.",
            bankRef: "Indiquez votre référence avec le virement.",
            keep: "Gardez le SMS de paiement et votre référence.",
            copy: "Copier", copied: "Copié",
            payNowLead: "Payez maintenant depuis votre téléphone. Un message vous demandera votre code PIN.",
            payPhone: "Numéro de téléphone qui paie",
            payButton: function (a) { return "Payer " + a; },
            paySending: "Envoi…",
            payWaiting: function (a) { return "Regardez votre téléphone et saisissez votre code PIN pour payer " + a + "."; },
            payDone: function (a) { return "Payé. Merci ! Nous avons reçu " + a + "."; },
            payFailed: "Le paiement n'a pas abouti. Vérifiez le numéro et votre solde, puis réessayez.",
            paySlow: "Pas encore reçu. Si vous avez saisi votre code PIN, cela s'affichera bientôt ici. Sinon, réessayez.",
            payPhoneBad: "Saisissez un numéro MTN ou Airtel, par exemple 078 123 4567.",
            payAlready: "Cette réservation est déjà payée.",
            payTooMany: "Trop d'essais. Patientez un moment, ou utilisez les coordonnées ci-dessous.",
            payError: "Le paiement n'a pas pu démarrer. Réessayez dans une minute, ou utilisez les coordonnées ci-dessous.",
            orBelow: "Ou payez avec ces coordonnées"
        }
    };

    function byId(id) { return document.getElementById(id); }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function lang() {
        var select = byId("languageSelect");
        var value = (select && select.value) || "en";
        return TEXT[value] ? value : "en";
    }

    function tx() { return TEXT[lang()]; }

    function rooms() {
        return typeof zebradormusRooms !== "undefined" && Array.isArray(zebradormusRooms) ? zebradormusRooms : [];
    }

    function roomInfo(room) {
        var translated = typeof getRoomTranslations === "function" ? getRoomTranslations(room) : { name: room.name || "", image: "images/room-standard.jpg" };
        return {
            id: typeof getRoomId === "function" ? getRoomId(room) : String(room._id || room.id || ""),
            name: translated.name,
            image: translated.image,
            price: typeof getRoomPrice === "function" ? getRoomPrice(room) : Number(room.pricePerNight),
            capacity: Number(room.capacity) || 2
        };
    }

    function money(amount) {
        return typeof formatRwf === "function" ? formatRwf(amount) : "RWF " + Number(amount).toLocaleString("en-US");
    }

    function stay() {
        return typeof getStay === "function" ? getStay() : { checkIn: null, checkOut: null, nights: 0, guests: 2 };
    }

    /* set a field and tell the rest of the page, as if the guest had changed it */
    function setField(id, value) {
        var field = byId(id);
        if (!field || field.value === value) return;
        field.value = value;
        field.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function isoDate(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
        var p = value.split("-").map(Number);
        var date = new Date(p[0], p[1] - 1, p[2]);
        return date.getMonth() === p[1] - 1 ? date : null;
    }

    /* ---------- what the guest already chose ---------- */

    var pendingRoom = "";

    function applyAddress() {
        var params = new URLSearchParams(window.location.search);
        var now = new Date();
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var checkIn = isoDate(params.get("in"));
        var checkOut = isoDate(params.get("out"));
        if (checkIn && checkIn >= today) {
            setField("checkIn", params.get("in"));
            if (checkOut && checkOut > checkIn) setField("checkOut", params.get("out"));
        }
        var guests = params.get("guests");
        if (/^[1-4]$/.test(guests || "")) setField("guests", guests);
        pendingRoom = params.get("room") || "";
    }

    /* ---------- which rooms are free for the chosen dates ---------- */

    var REFRESH_MS = 90 * 1000;
    var availability = { key: "", rooms: null };   /* rooms: { roomId: { available, totalRooms } } */
    var availabilityRequest = 0;
    var takenRoom = null;                          /* id of the room the guest had chosen, now booked */

    function dateKey() {
        var checkIn = byId("checkIn");
        var checkOut = byId("checkOut");
        var a = checkIn ? checkIn.value : "";
        var b = checkOut ? checkOut.value : "";
        return /^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b) && b > a ? a + "|" + b : "";
    }

    /* Only rooms that came from the booking server can be checked
       (the built-in list is shown when the server can't be reached). */
    function serverRooms() {
        var list = rooms();
        return list.length > 0 && list.every(function (room) { return /^[0-9a-f]{24}$/i.test(roomInfo(room).id); });
    }

    function roomAvailability(id) {
        return availability.rooms && availability.key === dateKey() ? availability.rooms[id] || null : null;
    }

    function checkAvailability() {
        var key = dateKey();

        if (key !== availability.key) {
            availability = { key: key, rooms: null };
            takenRoom = null;
        }

        render();

        if (!key || !serverRooms() || !window.ZD_API || !window.fetch) return;

        var request = ++availabilityRequest;
        var parts = key.split("|");
        var address = window.ZD_API + "/availability?checkIn=" + encodeURIComponent(parts[0]) + "&checkOut=" + encodeURIComponent(parts[1]);

        fetch(address, { cache: "no-store" })
            .then(function (response) { return response.ok ? response.json() : null; })
            .then(function (result) {
                if (request !== availabilityRequest || dateKey() !== key) return; /* the guest changed the dates meanwhile */
                if (!result || !result.success || !Array.isArray(result.rooms)) return;

                var byRoom = {};
                result.rooms.forEach(function (room) {
                    byRoom[String(room._id)] = { available: Number(room.available) || 0, totalRooms: Number(room.totalRooms) || 0 };
                });

                /* a room type that guests can no longer book is not in the answer: treat it as booked */
                rooms().forEach(function (room) {
                    var id = roomInfo(room).id;
                    if (!byRoom[id]) byRoom[id] = { available: 0, totalRooms: 0 };
                });

                availability = { key: key, rooms: byRoom };
                render();
            })
            .catch(function () { /* no answer: just don't show availability */ });
    }

    /* script.js sends this when the server says the room was taken while the guest filled in the form */
    function roomTaken(event) {
        var detail = (event && event.detail) || {};
        var id = String(detail.roomId || "");
        var key = dateKey();

        if (id && key) {
            if (!availability.rooms || availability.key !== key) availability = { key: key, rooms: {} };
            availability.rooms[id] = { available: 0, totalRooms: (availability.rooms[id] || {}).totalRooms || 0 };
            render();
        }

        checkAvailability();
    }

    /* the note above the room cards */
    function renderNote(list, s) {
        if (!note) return;
        var t = tx();
        var text = "";

        if (availability.rooms && availability.key === dateKey() && list.length) {
            var infos = list.map(roomInfo);
            var free = infos.filter(function (info) {
                var a = roomAvailability(info.id);
                return a && a.available > 0;
            });
            var fits = free.filter(function (info) { return s.guests <= info.capacity; });
            var allKnown = infos.every(function (info) { return roomAvailability(info.id); });

            if (allKnown && !free.length) text = t.allBooked;
            else if (takenRoom) {
                var takenInfo = infos.filter(function (info) { return info.id === takenRoom; })[0];
                text = t.taken(takenInfo ? takenInfo.name : "");
                if (fits.length) text += " " + t.stillFree(fits.map(function (info) { return info.name; }).join(", "));
                else if (allKnown) text += " " + t.noneFit(s.guests);
            } else if (allKnown && !fits.length) text = t.noneFit(s.guests);
        }

        note.textContent = text;
        note.hidden = !text;
    }

    /* ---------- the room cards ---------- */

    var box = null;
    var select = null;
    var note = null;

    function render() {
        if (!box || !select) return;
        var list = rooms();
        var t = tx();
        var s = stay();
        var hadFocus = box.contains(document.activeElement);

        /* pick the room from the address once the rooms have arrived */
        if (pendingRoom && Array.prototype.some.call(select.options, function (o) { return o.value === pendingRoom; })) {
            var wanted = pendingRoom;
            pendingRoom = "";
            setField("roomType", wanted);
            return; /* the change above calls render() again */
        }

        /* the chosen room is booked for these dates: let it go and show what is still free */
        var chosen = select.value ? roomAvailability(select.value) : null;
        if (chosen && chosen.available <= 0) {
            takenRoom = select.value;
            setField("roomType", "");
            return; /* the change above calls render() again */
        }

        var cards = list.map(function (room) {
            var info = roomInfo(room);
            var tooSmall = s.guests > info.capacity;
            var free = roomAvailability(info.id);
            var booked = !!free && free.available <= 0;

            var card = el("label", "room-option");
            var radio = el("input");
            radio.type = "radio";
            radio.name = "roomChoice";
            radio.value = info.id;
            radio.checked = select.value === info.id;
            radio.disabled = (tooSmall || booked) && !radio.checked;

            var photo = el("span", "room-option-photo");
            var image = el("img");
            image.src = info.image;
            image.alt = "";
            image.loading = "lazy";
            photo.appendChild(image);

            var text = el("span", "room-option-text");
            text.appendChild(el("strong", "room-option-name", info.name));
            text.appendChild(el("span", "room-option-meta", t.upTo(info.capacity)));
            if (info.price !== null && isFinite(info.price)) {
                var rate = el("span", "room-option-rate");
                rate.append(el("b", null, money(info.price)), document.createTextNode(" " + t.perNight));
                text.appendChild(rate);
            }
            if (booked) {
                text.appendChild(el("span", "room-option-status is-booked", t.booked));
            } else if (tooSmall) {
                text.appendChild(el("span", "room-option-warning", t.tooSmall(info.capacity)));
            } else {
                if (free) {
                    var few = free.totalRooms > 1 && free.available <= 2;
                    text.appendChild(el("span", "room-option-status is-free", few ? t.left(free.available) : t.free));
                }
                if (s.nights > 0 && info.price !== null && isFinite(info.price)) {
                    text.appendChild(el("span", "room-option-total", t.total(money(info.price * s.nights), s.nights)));
                }
            }

            var check = el("span", "room-option-check");
            check.setAttribute("aria-hidden", "true");

            card.append(radio, photo, text, check);
            card.classList.toggle("is-selected", radio.checked);
            card.classList.toggle("is-disabled", radio.disabled);
            card.classList.toggle("is-booked", booked);
            radio.addEventListener("change", function () {
                if (radio.checked) setField("roomType", info.id);
            });
            return card;
        });

        if (!cards.length) cards = [el("p", "room-status", select.options[0] ? select.options[0].textContent : "")];
        box.replaceChildren.apply(box, cards);

        if (hadFocus) {
            var checked = box.querySelector("input:checked") || box.querySelector("input:not(:disabled)");
            if (checked) checked.focus({ preventScroll: true });
        }
        renderNote(list, s);
        renderSummary();
    }

    /* the chosen room's photo and stay, above the total */
    function renderSummary() {
        var holder = byId("summaryRoom");
        if (!holder || !select) return;
        var room = null;
        rooms().forEach(function (r) { if (roomInfo(r).id === select.value) room = r; });
        holder.hidden = !room;
        if (!room) { holder.replaceChildren(); return; }

        var info = roomInfo(room);
        var t = tx();
        var s = stay();
        var image = el("img");
        image.src = info.image;
        image.alt = "";
        var text = el("div", "summary-room-text");
        text.appendChild(el("strong", null, info.name));
        if (s.checkIn && s.checkOut && s.nights > 0) {
            var shortDate = window.ZDDateRange && window.ZDDateRange.shortDate;
            if (shortDate) text.appendChild(el("span", null, shortDate(s.checkIn) + " – " + shortDate(s.checkOut)));
            text.appendChild(el("span", null, t.nightsGuests(s.nights, s.guests)));
        } else {
            text.appendChild(el("span", null, t.addDates));
        }
        holder.replaceChildren(image, text);
    }

    /* ---------- words on this page ---------- */

    function translate() {
        var t = tx();
        Array.prototype.forEach.call(document.querySelectorAll("[data-book]"), function (node) {
            var key = node.dataset.book;
            if (typeof t[key] === "string") node.textContent = t[key];
        });
    }

    /* ---------- after booking: how to pay ---------- */

    var lastPay = null;

    /* ----- paying online (Paypack): the prompt on the guest's phone ----- */

    var POLL_MS = 4000;
    var SLOW_AFTER_MS = 3 * 60 * 1000;
    var GIVE_UP_AFTER_MS = 10 * 60 * 1000;
    var online = { status: "idle", phone: "", id: "", started: 0, timer: 0, problem: "" };

    function rwandaPhone(value) {
        var digits = String(value || "").replace(/[\s()-]/g, "");
        if (digits.charAt(0) === "+") digits = digits.slice(1);
        if (digits.indexOf("250") === 0) digits = "0" + digits.slice(3);
        return /^07[2389]\d{7}$/.test(digits) ? digits : "";
    }

    function resetOnline() {
        clearTimeout(online.timer);
        var phoneField = byId("guestPhone");
        online = { status: "idle", phone: phoneField ? phoneField.value.trim() : "", id: "", started: 0, timer: 0, problem: "" };
    }

    function payApi(method, path, body) {
        return fetch(window.ZD_API + "/pay" + path, {
            method: method,
            headers: body ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
            body: body ? JSON.stringify(body) : undefined
        }).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (data) {
                if (!response.ok) { var error = new Error(data.message || "failed"); error.status = response.status; throw error; }
                return data;
            });
        });
    }

    function setOnline(status, problem) {
        online.status = status;
        online.problem = problem || "";
        if (status === "successful") renderPay(true);
        else updateOnline();
    }

    function poll() {
        clearTimeout(online.timer);
        if (!lastPay || !online.id) return;
        var waited = Date.now() - online.started;
        if (waited > GIVE_UP_AFTER_MS) return;
        payApi("GET", "/status/" + encodeURIComponent(online.id) + "?token=" + encodeURIComponent(lastPay.pay.payToken))
            .then(function (data) {
                var status = data.payment && data.payment.status;
                if (status === "successful") return setOnline("successful");
                if (status === "failed") return setOnline("failed");
                if (waited > SLOW_AFTER_MS && online.status !== "slow") setOnline("slow");
                online.timer = setTimeout(poll, online.status === "slow" ? 10000 : POLL_MS);
            })
            .catch(function () { online.timer = setTimeout(poll, 10000); });
    }

    function startOnline(event) {
        event.preventDefault();
        if (!lastPay || online.status === "sending" || online.status === "waiting") return;
        var phone = rwandaPhone(online.phone);
        if (!phone) {
            setOnline("problem", "payPhoneBad");
            var input = byId("payPhone");
            if (input) input.focus();
            return;
        }
        setOnline("sending");
        payApi("POST", "/start", { reference: lastPay.booking.bookingReference, token: lastPay.pay.payToken, phone: phone })
            .then(function (data) {
                online.id = data.payment.id;
                online.started = Date.now();
                if (data.payment.status === "successful") return setOnline("successful");
                setOnline("waiting");
                online.timer = setTimeout(poll, POLL_MS);
            })
            .catch(function (error) {
                var key = error.status === 400 ? "payPhoneBad" : error.status === 409 ? "payAlready" : error.status === 429 ? "payTooMany" : "payError";
                setOnline("problem", key);
            });
    }

    // the message under the button, and the button itself, follow the payment
    function updateOnline() {
        var t = tx();
        var note = byId("payNowStatus");
        var button = byId("payNowButton");
        if (!note || !button || !lastPay) return;
        var amount = money(lastPay.booking.totalPrice);
        var busy = online.status === "sending" || online.status === "waiting";
        button.disabled = busy;
        button.setAttribute("aria-disabled", String(busy));
        var text = online.status === "sending" ? t.paySending
            : online.status === "waiting" ? t.payWaiting(amount)
            : online.status === "failed" ? t.payFailed
            : online.status === "slow" ? t.paySlow
            : online.status === "problem" ? t[online.problem] || t.payError
            : "";
        note.textContent = text;
        note.className = "pay-now-status" + (online.status === "waiting" || online.status === "sending" ? " is-waiting" : "") +
            (online.status === "failed" || online.status === "problem" ? " is-problem" : "");
    }

    function onlineParts(t, amount) {
        if (online.status === "successful") {
            var done = el("p", "pay-done", t.payDone(amount));
            done.id = "payNowDone";
            done.tabIndex = -1;
            return [done];
        }
        var input = el("input");
        input.type = "tel";
        input.id = "payPhone";
        input.autocomplete = "tel";
        input.inputMode = "tel";
        input.maxLength = 16;
        input.value = online.phone;
        input.addEventListener("input", function () { online.phone = input.value; });
        var label = el("label", null, t.payPhone);
        label.htmlFor = "payPhone";
        var button = el("button", "btn btn-primary pay-now-button", t.payButton(amount));
        button.type = "submit";
        button.id = "payNowButton";
        var note = el("p", "pay-now-status");
        note.id = "payNowStatus";
        note.setAttribute("role", "status");
        note.setAttribute("aria-live", "polite");
        var form = el("form", "pay-now");
        form.noValidate = true;
        form.append(label, input, button, note);
        form.addEventListener("submit", startOnline);
        return [el("p", "pay-lead", t.payNowLead), form];
    }

    /* "Dial {dial}." with the code as a link that opens the phone's dialer (# is %23 in a tel: link) */
    function dialStep(template, code) {
        var parts = template.split("{dial}");
        var link = el("a", "pay-dial", code);
        link.href = "tel:" + code.replace(/#/g, "%23");
        return [parts[0], link, parts[1] || ""];
    }

    function copyButton(value, label) {
        var t = tx();
        var button = el("button", "pay-copy", t.copy);
        button.type = "button";
        button.setAttribute("aria-label", t.copy + ": " + label);
        button.addEventListener("click", function () {
            if (!navigator.clipboard || !navigator.clipboard.writeText) return;
            navigator.clipboard.writeText(value).then(function () {
                button.textContent = tx().copied;
                setTimeout(function () { button.textContent = tx().copy; }, 2000);
            }, function () { /* the guest can still read and type it */ });
        });
        return button;
    }

    function fact(label, value, options) {
        var row = el("div");
        var dd = el("dd");
        dd.appendChild(el("span", options && options.big ? "pay-code" : null, value));
        if (options && options.copy) dd.appendChild(copyButton(options.copy, label));
        row.append(el("dt", null, label), dd);
        return row;
    }

    function steps(items) {
        var list = el("ol", "pay-steps");
        items.forEach(function (item) {
            var li = el("li");
            (Array.isArray(item) ? item : [item]).forEach(function (part) {
                li.append(typeof part === "string" ? document.createTextNode(part) : part);
            });
            list.appendChild(li);
        });
        return list;
    }

    function renderPay(justPaid) {
        var box = byId("howToPay");
        if (!box) return;
        var p = lastPay && lastPay.pay;
        var booking = lastPay && lastPay.booking;
        if (!p || !booking || p.kind === "inn") {
            box.hidden = true;
            box.replaceChildren();
            return;
        }
        var t = tx();
        var ref = booking.bookingReference || "";
        var amount = money(booking.totalPrice);
        var parts = [el("h3", null, t.payTitle)];
        parts[0].id = "howToPayTitle";

        var wallet = p.kind === "momo" ? p.momo : p.kind === "airtel" ? p.airtel : null;
        var payOnline = Boolean(p.online && p.payToken && (p.kind === "momo" || p.kind === "airtel"));
        if (payOnline) parts = parts.concat(onlineParts(t, amount));
        if (payOnline && online.status === "successful") {
            // paid: nothing else to do
        } else if (wallet) {
            if (payOnline) parts.push(el("h4", "pay-or", t.orBelow));
            else parts.push(el("p", "pay-lead", p.kind === "momo" ? t.payMomo : t.payAirtel));
            var facts = el("dl", "pay-facts");
            facts.append(
                fact(p.kind === "momo" ? t.momoCode : t.airtelCode, wallet.code, { big: true, copy: wallet.code.replace(/\s/g, "") }),
                fact(t.nameShown, wallet.name),
                fact(t.amount, amount),
                fact(t.reference, ref)
            );
            parts.push(facts);
            parts.push(steps([
                wallet.shortcut ? dialStep(t.dial, wallet.shortcut) : (p.kind === "momo" ? t.openMomo : t.openAirtel),
                t.enterCode,
                t.checkName
            ]));
            parts.push(el("p", "pay-keep", t.keep));
        } else if (p.kind === "card") {
            parts.push(el("p", "pay-lead", p.bank ? t.payCard : t.payCardNoBank));
            if (p.bank) {
                var bank = el("dl", "pay-facts");
                bank.append(
                    fact(t.bank, p.bank.name),
                    fact(t.accountName, p.bank.accountName),
                    fact(t.accountNumber, p.bank.accountNumber, { big: true, copy: p.bank.accountNumber.replace(/[\s-]/g, "") }),
                    fact(t.amount, amount),
                    fact(t.reference, ref)
                );
                parts.push(bank);
                parts.push(el("p", "pay-keep", t.bankRef));
            }
        } else if (!payOnline) {
            parts.push(el("p", "pay-lead", t.payLater));
        }
        box.replaceChildren.apply(box, parts);
        box.hidden = false;
        if (payOnline) updateOnline();
        if (justPaid && byId("payNowDone")) byId("payNowDone").focus();
    }

    window.ZDHowToPay = {
        show: function (booking, pay) {
            resetOnline();
            lastPay = { booking: booking || {}, pay: pay || { kind: "unknown" } };
            renderPay();
        },
        hide: function () {
            resetOnline();
            lastPay = null;
            renderPay();
        }
    };

    /* ---------- "Back to the inn" goes back to where the guest was ---------- */

    function setUpBack() {
        var back = byId("backLink");
        if (!back) return;
        back.addEventListener("click", function (event) {
            var cameFromSite = false;
            try { cameFromSite = !!document.referrer && new URL(document.referrer).origin === window.location.origin; } catch (error) { /* keep the plain link */ }
            if (cameFromSite && window.history.length > 1) {
                event.preventDefault();
                window.history.back();
            }
        });
    }

    function init() {
        box = byId("roomOptions");
        select = byId("roomType");
        if (box) {
            note = el("p", "room-availability");
            note.id = "roomAvailability";
            note.setAttribute("role", "status");
            note.hidden = true;
            box.parentNode.insertBefore(note, box);
        }
        translate();
        setUpBack();
        applyAddress();

        if (select) {
            /* script.js refills the list when the rooms arrive and when the language changes */
            if ("MutationObserver" in window) {
                new MutationObserver(function () {
                    render();
                    if (dateKey() && !availability.rooms) checkAvailability();
                }).observe(select, { childList: true });
            }
            select.addEventListener("change", function () {
                if (select.value) takenRoom = null;
                render();
            });
        }
        ["checkIn", "checkOut"].forEach(function (id) {
            var field = byId(id);
            if (field) field.addEventListener("change", checkAvailability);
        });
        var guestsField = byId("guests");
        if (guestsField) guestsField.addEventListener("change", render);
        document.addEventListener("zd:room-taken", roomTaken);

        /* rooms get booked while guests fill in the form: look again now and then */
        setInterval(function () {
            if (document.visibilityState === "visible" && dateKey()) checkAvailability();
        }, REFRESH_MS);
        var language = byId("languageSelect");
        if (language) language.addEventListener("change", function () { setTimeout(function () { translate(); render(); renderPay(); }, 0); });

        render();
        checkAvailability();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
