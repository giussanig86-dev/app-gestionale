/**
 * Pagine pubbliche senza login: servizio inviato ad autista/fornitore, preventivo per il cliente,
 * modulo di prenotazione online. Accesso solo con token casuale (se ne salva l'hash) o slug,
 * con limiti di frequenza.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const S = require('./schemas');
const sharing = require('../services/sharing');
const quotes = require('../services/quotes');
const { env } = require('../config/env');

const r = express.Router();
const skip = () => env.NODE_ENV === 'test';
const lettura = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false, skip });
const scrittura = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, skip });

r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex'); next(); });

r.get('/servizi/:token', lettura, asyncHandler(async (req, res) => res.json(await sharing.publicView(req.params.token))));
r.post('/servizi/:token/risposta', scrittura, asyncHandler(async (req, res) => {
  res.json(await sharing.respond(req.params.token, { esito: req.body?.esito, nota: req.body?.nota }));
}));

r.get('/preventivi/:token', lettura, asyncHandler(async (req, res) => res.json(await quotes.publicView(req.params.token))));
r.post('/preventivi/:token/risposta', scrittura, asyncHandler(async (req, res) => {
  res.json(await quotes.respond(req.params.token, { esito: req.body?.esito }));
}));

r.get('/prenota/:slug', lettura, asyncHandler(async (req, res) => res.json((await quotes.bookingPage(req.params.slug)).view)));
r.post('/prenota/:slug', scrittura, validate(S.onlineBooking), asyncHandler(async (req, res) => {
  res.status(201).json(await quotes.onlineRequest(req.params.slug, req.body));
}));

module.exports = r;
