/* =========================================
   ZEBRA DOMUS INN
   How guests pay: the inn's MoMo Pay code, Airtel Money code and bank account,
   checked when the owner saves them, and turned into "how to pay" for one booking.
========================================= */

const PaymentDetails = require("../models/PaymentDetails");

const CODE = /^[0-9+ ]{3,20}$/;
const SHORTCUT = /^\*[0-9*]{2,38}#$/;
const ACCOUNT = /^[0-9 -]{5,30}$/;

function clean(value, max) {
  return String(value === undefined || value === null ? "" : value).trim().replace(/\s+/g, " ").slice(0, max);
}

async function currentDetails() {
  return PaymentDetails.findOne().sort({ updatedAt: -1, _id: -1 }).lean();
}

// what the dashboard shows (empty strings when nothing is saved yet)
function detailsForAdmin(d) {
  const wallet = (w) => ({ code: (w && w.code) || "", name: (w && w.name) || "", shortcut: (w && w.shortcut) || "" });
  return {
    momo: wallet(d && d.momo),
    airtel: wallet(d && d.airtel),
    bank: {
      name: (d && d.bank && d.bank.name) || "",
      accountName: (d && d.bank && d.bank.accountName) || "",
      accountNumber: (d && d.bank && d.bank.accountNumber) || "",
    },
    updatedByName: (d && d.updatedByName) || "",
    updatedAt: (d && d.updatedAt) || null,
  };
}

/* Checks what the owner typed. Each part (MoMo, Airtel, bank) is either left empty or filled
   enough for a guest to pay. Returns { error } or { values }. */
function readDetails(body) {
  const values = {};
  for (const [key, label] of [["momo", "MoMo Pay"], ["airtel", "Airtel Money"]]) {
    const raw = (body && body[key]) || {};
    const code = clean(raw.code, 20);
    const name = clean(raw.name, 60);
    const shortcut = clean(raw.shortcut, 40).replace(/\s/g, "");
    if (!code && !name && !shortcut) {
      values[key] = { code: "", name: "", shortcut: "" };
      continue;
    }
    if (!CODE.test(code)) return { error: `${label}: write the code or number (numbers only).` };
    if (name.length < 2) return { error: `${label}: write the name the payer will see on their phone.` };
    if (shortcut && !SHORTCUT.test(shortcut)) return { error: `${label}: the number to dial must start with * and end with #, like *182*…#.` };
    values[key] = { code, name, shortcut };
  }

  const bank = (body && body.bank) || {};
  const bankName = clean(bank.name, 60);
  const accountName = clean(bank.accountName, 80);
  const accountNumber = clean(bank.accountNumber, 30);
  if (bankName || accountName || accountNumber) {
    if (bankName.length < 2) return { error: "Bank: write the bank's name." };
    if (accountName.length < 2) return { error: "Bank: write the name on the account." };
    if (!ACCOUNT.test(accountNumber)) return { error: "Bank: write the account number (numbers only)." };
  }
  values.bank = { name: bankName, accountName, accountNumber };
  return { values };
}

function isSet(wallet) {
  return Boolean(wallet && wallet.code);
}

/* "How to pay" for one booking, from the way the guest chose to pay.
   kind: momo | airtel | card | inn, plus only the details that apply. */
function howToPay(paymentMethod, details) {
  const d = details || {};
  const bank = d.bank && d.bank.accountNumber ? { name: d.bank.name, accountName: d.bank.accountName, accountNumber: d.bank.accountNumber } : null;
  const wallet = (w) => (isSet(w) ? { code: w.code, name: w.name, shortcut: w.shortcut || "" } : null);
  if (paymentMethod === "MTN Mobile Money") return { kind: "momo", momo: wallet(d.momo), bank };
  if (paymentMethod === "Airtel Money") return { kind: "airtel", airtel: wallet(d.airtel), bank };
  if (paymentMethod === "Visa/Mastercard") return { kind: "card", bank };
  return { kind: "inn" };
}

module.exports = { currentDetails, detailsForAdmin, readDetails, howToPay };
