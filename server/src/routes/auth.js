const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { signToken, requireAuth } = require('../middleware/auth');

router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 }), asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  const user = await User.findOne({ email: String(email || '').toLowerCase() }).select('+passwordHash');
  if (!user || !user.attivo || !(await user.checkPassword(String(password || '')))) throw new AppError('Credenziali non valide', 401);
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ token: signToken(user), user: user.toJSON() });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).populate('tenantId', 'denominazione nome cognome partitaIva fornitore corrispettiviMode tipoAttivita');
  res.json(user);
}));

module.exports = router;
