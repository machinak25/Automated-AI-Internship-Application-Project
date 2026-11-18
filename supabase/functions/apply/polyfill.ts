// Shared engine modules use Node's global Buffer; provide it before anything else loads.
import { Buffer } from 'node:buffer';
// deno-lint-ignore no-explicit-any
(globalThis as typeof globalThis & { Buffer?: typeof Buffer }).Buffer ??= Buffer;
