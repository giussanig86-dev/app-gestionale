/**
 * Seed: regole IVA e impostazioni di default, utente studio, cliente demo.
 *   STUDIO_EMAIL=... STUDIO_PASSWORD=... npm run seed
 */
const mongoose = require('mongoose');
const { connectDb } = require('../config/db');
const TaxRule = require('../models/TaxRule');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const Vehicle = require('../models/Vehicle');
const Customer = require('../models/Customer');
const defaultRules = require('../fiscal/defaultRules');

async function main() {
  await connectDb();
  if (!(await TaxRule.countDocuments({ tenantId: null }))) {
    await TaxRule.insertMany(defaultRules.map((r) => ({ validata: false, ...r, validataIl: r.validata ? new Date() : undefined, tenantId: null })));
    console.log(`Regole IVA di default: ${defaultRules.length} (quelle non ancora validate vanno confermate dalla console)`);
  }
  const email = process.env.STUDIO_EMAIL || 'studio@example.it';
  if (!(await User.exists({ email }))) {
    const u = new User({ email, ruolo: 'studio', nome: 'Studio', cognome: 'GDS' });
    await u.setPassword(process.env.STUDIO_PASSWORD || 'CambiaSubito-2026!');
    await u.save();
    console.log(`Utente studio: ${email}`);
  }
  if (process.env.SEED_DEMO === 'true' && !(await Tenant.exists({ partitaIva: '01234567890' }))) {
    const t = await Tenant.create({
      formaGiuridica: 'ditta_individuale', nome: 'Mario', cognome: 'Demo', partitaIva: '01234567890', codiceFiscale: 'DMEMRA80A01G388X',
      regimeFiscale: 'forfettario', tipoAttivita: 'ncc', codiciAteco: ['49.32.20'], email: 'demo-ncc@example.it',
      sede: { via: 'Via Roma', civico: '1', cap: '27012', comune: 'Certosa di Pavia', provincia: 'PV' },
      onboarding: { stato: 'bozza', steps: {} },
    });
    const titolare = new User({ email: 'titolare@example.it', ruolo: 'titolare', tenantId: t._id, nome: 'Mario', cognome: 'Demo' });
    await titolare.setPassword('Titolare-2026!');
    await titolare.save();
    const autista = new User({ email: 'autista@example.it', ruolo: 'autista', tenantId: t._id, nome: 'Luca', cognome: 'Autista' });
    await autista.setPassword('Autista-2026!');
    await autista.save();
    await Vehicle.create({ tenantId: t._id, targa: 'AB123CD', marcaModello: 'Mercedes Classe V', posti: 7, licenza: { tipo: 'ncc', numero: '12', comune: 'Certosa di Pavia' } });
    await Customer.create({ tenantId: t._id, tipo: 'b2b', categoria: 'hotel', denominazione: 'Hotel Demo Srl', partitaIva: '09876543210', codiceDestinatario: 'ABC1234', sede: { via: 'Corso Strada Nuova', civico: '10', cap: '27100', comune: 'Pavia', provincia: 'PV' } });
    console.log('Cliente demo creato (titolare@example.it / autista@example.it)');
  }
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
