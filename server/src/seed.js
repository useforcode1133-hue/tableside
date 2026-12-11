require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { User, Table, MenuItem, Settings } = require('./models');
const img = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=75`;
(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  await User.updateOne({ email: process.env.ADMIN_EMAIL.toLowerCase() },
    { $setOnInsert: { name: 'Owner', password: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12), role: 'admin' } }, { upsert: true });
  await Settings.updateOne({ key: 'main' }, { $setOnInsert: { allowCancel: false } }, { upsert: true });
  for (let n = 1; n <= 10; n++) await Table.updateOne({ number: n }, { $setOnInsert: { token: crypto.randomBytes(12).toString('hex') } }, { upsert: true });
  if (!(await MenuItem.countDocuments())) await MenuItem.insertMany([
    { name: 'Wood-fired Margherita', category: 'Mains', price: 449, description: 'San Marzano tomato, buffalo mozzarella, basil.', image: img('photo-1565299624946-b28f40a0ae38') },
    { name: 'Smash Burger', category: 'Mains', price: 389, description: 'Double patty, aged cheddar, house pickles.', image: img('photo-1568901346375-23c9450c58cd') },
    { name: 'Grilled Skewers', category: 'Starters', price: 329, description: 'Charred over coal, mint chutney.', image: img('photo-1555939594-58d7cb561ad1') },
    { name: 'Garden Bowl', category: 'Starters', price: 279, description: 'Seasonal greens, citrus dressing, seeds.', image: img('photo-1540189549336-e6e99c3679fe') },
    { name: 'Fluffy Pancakes', category: 'Desserts', price: 249, description: 'Maple syrup, berries, whipped butter.', image: img('photo-1567620905732-2d1ec7ab7445') },
  ]);
  console.log('Seeded. Admin:', process.env.ADMIN_EMAIL); process.exit(0);
})();
