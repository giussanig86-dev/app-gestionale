const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
  via: { type: String, trim: true },
  civico: { type: String, trim: true },
  cap: { type: String, trim: true, match: /^\d{5}$/ },
  comune: { type: String, trim: true },
  provincia: { type: String, trim: true, uppercase: true, maxlength: 2 },
  nazione: { type: String, default: 'IT', uppercase: true },
}, { _id: false });

const tenantRef = { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true };

module.exports = { addressSchema, tenantRef };
