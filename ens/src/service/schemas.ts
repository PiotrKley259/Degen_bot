// Request validation against the shared contract: shared/ens/*.schema.json.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

export const SHARED_ENS_DIR = fileURLToPath(new URL('../../../shared/ens/', import.meta.url))

const ajv = new Ajv2020({ allErrors: true, strict: false })
;(addFormats as unknown as (a: Ajv2020) => void)(ajv)
for (const file of readdirSync(SHARED_ENS_DIR)) {
  if (file.endsWith('.schema.json')) ajv.addSchema(JSON.parse(readFileSync(`${SHARED_ENS_DIR}${file}`, 'utf8')), file)
}

export function validator(schemaFile: string): ValidateFunction {
  const v = ajv.getSchema(schemaFile)
  if (!v) throw new Error(`schema ${schemaFile} not found in ${SHARED_ENS_DIR}`)
  return v
}

/** First few validation errors as one readable line. */
export function describeErrors(v: ValidateFunction): string {
  return (v.errors ?? [])
    .slice(0, 4)
    .map((e) => `${e.instancePath || '(body)'} ${e.message ?? 'is invalid'}`)
    .join('; ')
}
