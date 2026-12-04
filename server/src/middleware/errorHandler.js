const { AcubeError } = require('../acube/errors');

// eslint-disable-next-line no-unused-vars
module.exports = (err, req, res, _next) => {
  let status = err.status || 500;
  let message = err.message;
  let details = err.details;
  if (err instanceof AcubeError) {
    status = err.status >= 500 ? 502 : err.status === 401 ? 502 : err.status;
    message = `A-Cube: ${err.detail || err.message}`;
  }
  if (err.name === 'ValidationError') { status = 422; details = Object.values(err.errors).map((e) => e.message); }
  if (err.code === 11000) { status = 409; message = 'Elemento già esistente'; details = err.keyValue; }
  if (err.code === 'REGOLA_IVA_MANCANTE') status = 422;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: message, ...(details ? { details } : {}) });
};
