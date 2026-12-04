const AppError = require('../utils/AppError');

/** Valida req.body con uno schema zod e sostituisce il body con i dati puliti. */
const validate = (schema) => (req, _res, next) => {
  const r = schema.safeParse(req.body);
  if (!r.success) {
    return next(new AppError('Dati non validi', 422, r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)));
  }
  req.body = r.data;
  next();
};

module.exports = { validate };
