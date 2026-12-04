const AuditLog = require('../models/AuditLog');
const { redact } = require('../utils/redact');

async function audit(req, azione, { entita, entitaId, dettagli, tenantId } = {}) {
  try {
    await AuditLog.create({
      tenantId: tenantId || req?.tenantId,
      userId: req?.user?._id,
      azione,
      entita,
      entitaId: entitaId ? String(entitaId) : undefined,
      dettagli: redact(dettagli),
      ip: req?.ip,
    });
  } catch (e) {
    console.error('Audit log fallito:', e.message);
  }
}

module.exports = { audit };
