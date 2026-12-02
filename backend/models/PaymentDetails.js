const mongoose = require("mongoose");

/* How guests pay the inn: shown to a guest after they book with MoMo, Airtel Money or a card.
   One record (the newest counts). Nothing secret: these are the codes the inn gives customers. */
const walletSchema = new mongoose.Schema(
  {
    code: { type: String, default: "" }, // MoMo Pay merchant code, or the Airtel Money code or number
    name: { type: String, default: "" }, // the name the payer sees on their phone
    shortcut: { type: String, default: "" }, // optional: what to dial, exactly as it works (e.g. *182*…#)
  },
  { _id: false }
);

const paymentDetailsSchema = new mongoose.Schema(
  {
    momo: { type: walletSchema, default: () => ({}) },
    airtel: { type: walletSchema, default: () => ({}) },
    bank: {
      name: { type: String, default: "" },
      accountName: { type: String, default: "" },
      accountNumber: { type: String, default: "" },
    },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("PaymentDetails", paymentDetailsSchema);
