/** CRUD generico per le entità del tenant (filtro tenantId sempre applicato). */
const express = require('express');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');

function crudRouter(Model, schema, { writeRoles = ['studio', 'titolare'], readRoles = ['studio', 'titolare', 'autista'], sort = { createdAt: -1 }, name } = {}) {
  const r = express.Router();
  r.get('/', requireRole(...readRoles), asyncHandler(async (req, res) => {
    const q = { tenantId: req.tenantId };
    if (req.query.attivo !== undefined) q.attivo = req.query.attivo === 'true';
    res.json(await Model.find(q).sort(sort).limit(Math.min(Number(req.query.limit) || 500, 2000)));
  }));
  r.get('/:id', requireRole(...readRoles), asyncHandler(async (req, res) => {
    const doc = await Model.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!doc) throw new AppError('Non trovato', 404);
    res.json(doc);
  }));
  r.post('/', requireRole(...writeRoles), validate(schema), asyncHandler(async (req, res) => {
    const doc = await Model.create({ ...req.body, tenantId: req.tenantId, ...(Model.schema.path('createdBy') ? { createdBy: req.user._id } : {}) });
    await audit(req, `${name}.create`, { entita: name, entitaId: doc._id });
    res.status(201).json(doc);
  }));
  r.patch('/:id', requireRole(...writeRoles), validate(schema.innerType ? schema.innerType().partial() : schema.partial()), asyncHandler(async (req, res) => {
    const doc = await Model.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId }, { $set: req.body }, { new: true, runValidators: true });
    if (!doc) throw new AppError('Non trovato', 404);
    await audit(req, `${name}.update`, { entita: name, entitaId: doc._id, dettagli: req.body });
    res.json(doc);
  }));
  r.delete('/:id', requireRole(...writeRoles), asyncHandler(async (req, res) => {
    const filter = { _id: req.params.id, tenantId: req.tenantId };
    const doc = Model.schema.path('attivo')
      ? await Model.findOneAndUpdate(filter, { attivo: false }, { new: true })
      : await Model.findOneAndDelete(filter);
    if (!doc) throw new AppError('Non trovato', 404);
    await audit(req, `${name}.disable`, { entita: name, entitaId: doc._id });
    res.json(doc);
  }));
  return r;
}

module.exports = { crudRouter };
