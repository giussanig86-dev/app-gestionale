const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { env } = require('../config/env');

function signToken(user) {
  return jwt.sign({ sub: String(user._id), ruolo: user.ruolo }, env.JWT_SECRET, { expiresIn: '12h' });
}

const requireAuth = asyncHandler(async (req, _res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new AppError('Autenticazione richiesta', 401);
  let payload;
  try { payload = jwt.verify(token, env.JWT_SECRET); } catch { throw new AppError('Token non valido o scaduto', 401); }
  const user = await User.findById(payload.sub);
  if (!user || !user.attivo) throw new AppError('Utente non attivo', 401);
  req.user = user;
  next();
});

const requireRole = (...ruoli) => (req, _res, next) => {
  if (!ruoli.includes(req.user.ruolo)) return next(new AppError('Operazione non consentita per il tuo ruolo', 403));
  next();
};

/**
 * Isolamento multi-tenant: imposta req.tenantId.
 * - titolare/autista: sempre il proprio tenant (ignora qualsiasi header);
 * - studio: deve indicare il cliente con l'header X-Tenant-Id (o ?tenantId).
 */
const tenantScope = asyncHandler(async (req, _res, next) => {
  if (req.user.ruolo === 'studio') {
    const id = req.headers['x-tenant-id'] || req.query.tenantId;
    if (!id || !mongoose.isValidObjectId(id)) throw new AppError('Seleziona un cliente (X-Tenant-Id)', 400);
    if (!(await Tenant.exists({ _id: id }))) throw new AppError('Cliente non trovato', 404);
    req.tenantId = new mongoose.Types.ObjectId(String(id));
  } else {
    req.tenantId = req.user.tenantId;
  }
  next();
});

module.exports = { signToken, requireAuth, requireRole, tenantScope };
