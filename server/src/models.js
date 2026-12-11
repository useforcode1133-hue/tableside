const mongoose = require('mongoose');
const { Schema, model } = mongoose;

const User = model('User', new Schema({
  name: String,
  email: { type: String, unique: true, required: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['admin', 'staff'], default: 'staff' },
}, { timestamps: true }));

const Table = model('Table', new Schema({
  number: { type: Number, unique: true, required: true },
  token: { type: String, unique: true, required: true }, // secret embedded in the QR code
}));

const MenuItem = model('MenuItem', new Schema({
  name: { type: String, required: true, trim: true },
  description: String,
  price: { type: Number, required: true, min: 0 },
  category: { type: String, index: true },
  image: String,
  available: { type: Boolean, default: true },
}, { timestamps: true }));

const Settings = model('Settings', new Schema({
  key: { type: String, default: 'main', unique: true },
  allowCancel: { type: Boolean, default: false }, // admin toggle: can customers cancel a sent order?
  restaurantName: { type: String, default: 'My Restaurant' },
}));

const orderSchema = new Schema({
  code: { type: String, unique: true },
  table: { type: Number, index: true },
  items: [{ item: Schema.Types.ObjectId, name: String, price: Number, qty: Number, _id: false }],
  note: String,
  total: Number,
  status: { type: String, enum: ['placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled', 'rejected'], default: 'placed', index: true },
  clientRequestId: String,
  cancelledBy: String,
}, { timestamps: true });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ table: 1, clientRequestId: 1 }, { unique: true, sparse: true }); // double-tap protection
const Order = model('Order', orderSchema);

module.exports = { User, Table, MenuItem, Settings, Order };
