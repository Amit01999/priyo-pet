import { loadOpenApi } from '../src/db/postgres/application/openapi.js';

console.info(JSON.stringify(await loadOpenApi(),null,2));
