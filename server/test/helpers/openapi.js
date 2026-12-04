/** Valida i payload generati contro gli schemi OpenAPI (A-Cube e Openapi) in docs/openapi. */
const fs = require('fs');
const path = require('path');
const Ajv2020 = require('ajv/dist/2020');
const addFormats = require('ajv-formats');

const DIR = path.join(__dirname, '../../../docs/openapi');
const cache = new Map();

/**
 * Lo schema A-Cube contiene costrutti generati come
 *   "numero": { "allOf": [{ "type": "string" }, { "type": "integer" }] }
 * che nessun valore può soddisfare: il significato è "stringa oppure intero".
 * Li trasformiamo in anyOf (solo quando ogni ramo contiene unicamente "type").
 */
function fixTypeAllOf(node) {
  if (Array.isArray(node)) return node.map(fixTypeAllOf);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) out[k] = fixTypeAllOf(v);
  if (Array.isArray(out.allOf) && out.allOf.length > 1 && out.allOf.every((x) => x && Object.keys(x).length === 1 && x.type)) {
    out.anyOf = out.allOf;
    delete out.allOf;
  }
  return out;
}

function ajvFor(file) {
  if (cache.has(file)) return cache.get(file);
  const spec = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  // A-Cube accetta date "YYYY-MM-DD" anche dove lo schema dice date-time
  ajv.addFormat('date-time', /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/);
  ajv.addSchema({ $id: 'spec', components: fixTypeAllOf(spec.components) });
  const entry = { ajv, spec };
  cache.set(file, entry);
  return entry;
}

function requestValidator(file, method, apiPath, contentType) {
  const { ajv, spec } = ajvFor(file);
  const op = spec.paths[apiPath][method];
  const content = op.requestBody.content;
  const schema = content[contentType || Object.keys(content).find((c) => c.includes('json'))].schema;
  const rewritten = JSON.parse(JSON.stringify(schema).replace(/"#\/components\//g, '"spec#/components/'));
  const validate = ajv.compile(rewritten);
  return (payload) => {
    const ok = validate(payload);
    return { ok, errors: ok ? [] : validate.errors.map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`) };
  };
}

/** Valida contro un componente (es. "POSTEReceipt") invece che contro il corpo di un'operazione. */
function schemaValidator(file, name) {
  const { ajv } = ajvFor(file);
  const validate = ajv.compile({ $ref: `spec#/components/schemas/${name}` });
  return (payload) => {
    const ok = validate(payload);
    return { ok, errors: ok ? [] : validate.errors.map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`) };
  };
}

module.exports = { requestValidator, schemaValidator };
