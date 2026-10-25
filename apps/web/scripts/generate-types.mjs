import { readFileSync, writeFileSync } from 'node:fs';
const schemas = JSON.parse(readFileSync(new URL('../../../docs/openapi_p0.json', import.meta.url), 'utf8')).components.schemas;
function type(s) {
  if (s.$ref) return s.$ref.split('/').at(-1);
  if (s.enum) return s.enum.map(JSON.stringify).join(' | ');
  if (s.anyOf) return s.anyOf.map(type).join(' | ');
  if (s.type === 'array') return `Array<${type(s.items)}>`;
  if (s.type === 'object') {
    if (s.properties) return `{\n${Object.entries(s.properties).map(([k, v]) => `  ${k}${s.required?.includes(k) ? '' : '?'}: ${type(v)};`).join('\n')}\n}`;
    return `Record<string, ${typeof s.additionalProperties === 'object' ? type(s.additionalProperties) : 'unknown'}>`;
  }
  return { integer: 'number', number: 'number', string: 'string', boolean: 'boolean', null: 'null' }[s.type] ?? 'unknown';
}
const output = '// Generated from docs/openapi_p0.json. Run npm run types.\n' + Object.entries(schemas).map(([name, schema]) => `export type ${name} = ${type(schema)};\n`).join('\n');
writeFileSync(new URL('../src/contracts.ts', import.meta.url), output);
