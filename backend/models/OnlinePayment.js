const mongoose = require("mongoose");

/* One try to pay a booking online (Paypack: MTN MoMo or Airtel Money).
   The guest gets a prompt on their phone; Paypack tells us when it is done. */
const onlinePaymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    bookingReference: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 }, // RWF, from the booking (never from the browser)
    phone: { type: String, required: true }, // 07xxxxxxxx
    provider: { type: String, default: "paypack" },
    ref: { type: String, default: "", index: true }, // Paypack's reference for the transaction
    idempotencyKey: { type: String, required: true },
    status: { type: String, enum: ["pending", "successful", "failed"], default: "pending" },
    network: { type: String, default: "" }, // mtn | airtel, as Paypack reports it
    fee: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 }, // what Paypack says was paid
    processedAt: { type: Date },
    lastCheckedAt: { type: Date },
    recorded: { type: Boolean, default: false }, // booking marked paid and money in written
    problem: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("OnlinePayment", onlinePaymentSchema);
