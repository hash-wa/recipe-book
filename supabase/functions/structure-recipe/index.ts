// Entry point for the structure-recipe Edge Function. The logic is in handler.ts, so tests can call it.
import { handle } from './handler.ts';

Deno.serve(handle);
