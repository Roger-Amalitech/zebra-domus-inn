/* =========================================
   ZEBRA DOMUS INN
   Paying a booking on the website (Paypack: MTN MoMo and Airtel Money).

   POST /api/pay/start           { reference, token, phone } -> { payment: { id, status } }
                                 sends the payment prompt to the guest's phone. The token
                                 comes with the booking reply, so only the person who made
                                 the booking can start a payment for it. The amount is the
                                 booking's price, never a number from the browser.
   GET  /api/pay/status/:id?token=…  -> { payment: { status } }  pending | successful | failed
                                 asks Paypack itself when its message is late.
   POST /api/pay/webhook         Paypack's signed message when a payment is done
                                 (server.js passes the raw body; HEAD answers Paypack's check).

   A successful payment marks the booking paid and writes the money in, once.
========================================= */

const express = require("express");
const crypto = require("crypto");
const mongoose = require("mongoose");

const Booking = require("../models/Booking");
const OnlinePayment = require("../models/OnlinePayment");
const paypack = require("../utils/paypack");
const { recordMoneyIn } = require("../utils/money");
const { audit } = require("../utils/audit");
const { makeLimit } = require("../utils/limits");
const { innToday, parseDay } = require("../utils/availability");

const router = express.Router();

const ONLINE_METHODS = { "MTN Mobile Money": "momo", "Airtel Money": "airtel" };
const PAID_ONLINE = { _id: undefined, name: "Paid online (Paypack)", role: "" };
const STALE_MS = 15 * 1000; // ask Paypack ourselves when its message is this late
const CHECK_EVERY_MS = 10 * 1000;

const startsPerHour = makeLimit(8, 60 * 60 * 1000); // per internet address
const startsPerBooking = makeLimit(5, 60 * 60 * 1000);
const checksPerHour = makeLimit(900, 60 * 60 * 1000);

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest();
}

function tokenMatches(booking, token) {
  if (!booking || !booking.payTokenHash || !token) return false;
  const stored = Buffer.from(booking.payTokenHash, "hex");
  const given = hashToken(token);
  return stored.length === given.length && crypto.timingSafeEqual(stored, given);
}

// 078 123 4567, +250781234567, 250781234567 -> 0781234567 (MTN 078/079, Airtel 072/073)
function rwandaPhone(value) {
  let digits = String(value || "").replace(/[\s()-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("250")) digits = "0" + digits.slice(3);
  return /^07[2389]\d{7}$/.test(digits) ? digits : "";
}

function publicPayment(payment) {
  return { id: String(payment._id), status: payment.status, amount: payment.amount };
}

function bad(res, message, status = 400) {
  return res.status(status).json({ success: false, message });
}

/* A payment Paypack says is done: save what it says, and when it succeeded, mark the
   booking paid and write the money in (only once, whichever message comes first). */
async function settle(payment, tx) {
  const status = tx.status === "successful" ? "successful" : tx.status === "failed" ? "failed" : "pending";
  if (status === "pending") return payment;

  const update = {
    status,
    network: String(tx.provider || "").toLowerCase().slice(0, 20),
    fee: Number(tx.fee) || 0,
    paidAmount: Number(tx.amount) || 0,
    processedAt: tx.processed_at ? new Date(tx.processed_at) : new Date(),
  };
  if (status === "successful" && update.paidAmount && update.paidAmount !== payment.amount) {
    update.problem = `Paypack says RWF ${update.paidAmount} was paid; the booking asked RWF ${payment.amount}.`;
  }
  // a successful payment never goes back to failed
  const saved = await OnlinePayment.findOneAndUpdate(
    { _id: payment._id, status: { $ne: "successful" } },
    { $set: update },
    { new: true }
  );
  const current = saved || (await OnlinePayment.findById(payment._id));
  if (current.status !== "successful") {
    if (status === "failed") await audit(PAID_ONLINE, "bookings", `Online payment for booking ${payment.bookingReference} did not go through (${payment.phone.slice(0, 3)}…${payment.phone.slice(-3)})`);
    return current;
  }

  // write the money in once: only the first message gets to set "recorded"
  const first = await OnlinePayment.findOneAndUpdate({ _id: current._id, recorded: false }, { $set: { recorded: true } }, { new: true });
  if (!first) return current;

  const amount = first.paidAmount || first.amount;
  const booking = await Booking.findById(first.booking).populate("room", "name");
  const method = first.network === "airtel" ? "airtel" : first.network === "mtn" ? "momo" : ONLINE_METHODS[booking && booking.paymentMethod] || "momo";
  // staff may already have marked it paid by hand: then no second money in
  const wasPaid = booking && booking.paymentStatus === "paid";
  if (booking && !wasPaid) {
    await Booking.updateOne({ _id: booking._id }, { $set: { paymentStatus: "paid" } });
    await recordMoneyIn({
      person: PAID_ONLINE,
      amount,
      day: parseDay(innToday()),
      method,
      source: "booking",
      sourceId: booking._id,
      sourceRef: booking.bookingReference,
      income: "rooms",
      description: `${booking.room ? booking.room.name : "Room"}, booking ${booking.bookingReference}, paid online`,
      customerName: booking.guestName,
      note: `Paypack ${first.ref}${first.fee ? `, fee RWF ${first.fee}` : ""}`,
    });
  }
  const words = [`Booking ${first.bookingReference}${booking ? ` (${booking.guestName})` : ""}: paid RWF ${amount.toLocaleString("en-US")} online by ${method === "airtel" ? "Airtel Money" : "MTN MoMo"}`];
  if (wasPaid) words.push("it was already marked paid, so no second money in was written: check it was not paid twice");
  if (booking && booking.bookingStatus === "cancelled") words.push("the booking is cancelled: give the money back or bring the booking back");
  if (first.problem) words.push(first.problem);
  await audit(PAID_ONLINE, "bookings", words.join(". "));
  return first;
}

/* ---------- Start: the prompt on the guest's phone ---------- */

router.post("/start", async (req, res) => {
  try {
    if (!paypack.configured()) return bad(res, "Paying online is not available. Please use the payment details shown.", 503);
    const ip = req.ip || "unknown";
    if (startsPerHour.full(ip)) return bad(res, "Too many payment tries from this connection. Please wait a while, or use the payment details shown.", 429);

    const body = req.body || {};
    const reference = String(body.reference || "").trim().toUpperCase();
    if (!/^ZDI-[0-9A-F]{8}$/.test(reference)) return bad(res, "This booking can't be paid here.", 404);
    const phone = rwandaPhone(body.phone);
    if (!phone) return bad(res, "Write an MTN or Airtel number, like 078 123 4567.");

    const booking = await Booking.findOne({ bookingReference: reference }).select("+payTokenHash");
    if (!booking || !tokenMatches(booking, body.token)) return bad(res, "This booking can't be paid here.", 404);
    if (!ONLINE_METHODS[booking.paymentMethod]) return bad(res, "This booking is paid another way.");
    if (booking.paymentStatus === "paid") return bad(res, "This booking is already paid.", 409);
    if (booking.bookingStatus === "cancelled") return bad(res, "This booking was cancelled.", 409);
    if (startsPerBooking.full(reference)) return bad(res, "Too many payment tries for this booking. Please wait a while, or use the payment details shown.", 429);

    // one prompt at a time: a try from the last 2 minutes that is still waiting is reused
    const waiting = await OnlinePayment.findOne({ booking: booking._id, status: "pending", createdAt: { $gt: new Date(Date.now() - 2 * 60 * 1000) } }).sort({ createdAt: -1 });
    if (waiting && waiting.phone === phone) return res.json({ success: true, payment: publicPayment(waiting) });

    startsPerHour.add(ip);
    startsPerBooking.add(reference);

    const amount = Math.round(booking.totalPrice || 0);
    if (amount < 100) return bad(res, "This booking can't be paid here.");
    const idempotencyKey = crypto.randomBytes(16).toString("hex"); // 32 characters

    let tx;
    try {
      tx = await paypack.cashin(amount, phone, idempotencyKey);
    } catch (error) {
      console.error("Paypack cashin failed:", error.message);
      return bad(res, "The payment could not be started. Please try again in a minute, or use the payment details shown.", 502);
    }
    if (!tx || !tx.ref) return bad(res, "The payment could not be started. Please try again in a minute, or use the payment details shown.", 502);

    const payment = await OnlinePayment.create({
      booking: booking._id,
      bookingReference: reference,
      amount,
      phone,
      ref: String(tx.ref),
      idempotencyKey,
      status: "pending",
    });
    await audit(PAID_ONLINE, "bookings", `Online payment asked for booking ${reference}: RWF ${amount.toLocaleString("en-US")} from ${phone.slice(0, 3)}…${phone.slice(-3)}`);
    return res.status(201).json({ success: true, payment: publicPayment(payment) });
  } catch (error) {
    console.error("Online payment start failed:", error.message);
    return bad(res, "Something went wrong. Please try again, or use the payment details shown.", 500);
  }
});

/* ---------- Status: waiting for the PIN ---------- */

router.get("/status/:id", async (req, res) => {
  try {
    const ip = req.ip || "unknown";
    if (checksPerHour.full(ip)) return bad(res, "Too many checks. Please wait a little.", 429);
    checksPerHour.add(ip);
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Not found.", 404);

    let payment = await OnlinePayment.findById(req.params.id);
    if (!payment) return bad(res, "Not found.", 404);
    const booking = await Booking.findById(payment.booking).select("+payTokenHash");
    if (!tokenMatches(booking, req.query.token)) return bad(res, "Not found.", 404);

    // Paypack's message is late (or no webhook is set up): ask Paypack, at most every 10 seconds
    const now = Date.now();
    const late = now - payment.createdAt.getTime() > STALE_MS;
    const checkedLongAgo = !payment.lastCheckedAt || now - payment.lastCheckedAt.getTime() > CHECK_EVERY_MS;
    if (payment.status === "pending" && late && checkedLongAgo && paypack.configured()) {
      await OnlinePayment.updateOne({ _id: payment._id }, { $set: { lastCheckedAt: new Date() } });
      try {
        const tx = await paypack.findTransaction(payment.ref);
        if (tx) payment = await settle(payment, tx);
      } catch (error) {
        console.error("Paypack check failed:", error.message);
      }
    }
    return res.json({ success: true, payment: publicPayment(payment) });
  } catch (error) {
    console.error("Online payment status failed:", error.message);
    return bad(res, "Something went wrong.", 500);
  }
});

/* ---------- Webhook: Paypack's signed message (raw body from server.js) ---------- */

async function webhook(req, res) {
  if (req.method === "HEAD") return res.status(200).end(); // Paypack checks the address first
  try {
    if (!paypack.signatureIsValid(req.body, req.get("x-paypack-signature"))) {
      return res.status(401).json({ success: false });
    }
    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch (error) {
      return res.status(400).json({ success: false });
    }
    const tx = event && event.data;
    if (!tx || !tx.ref || String(tx.kind).toUpperCase() !== "CASHIN") return res.json({ success: true });
    const payment = await OnlinePayment.findOne({ ref: String(tx.ref) });
    if (payment) await settle(payment, tx);
    return res.json({ success: true });
  } catch (error) {
    console.error("Paypack webhook failed:", error.message);
    return res.status(500).json({ success: false });
  }
}

module.exports = { router, webhook, hashToken };
