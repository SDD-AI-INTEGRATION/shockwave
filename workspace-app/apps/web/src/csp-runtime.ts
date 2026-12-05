import {z} from 'zod';

// Avoid the JIT capability probe, which is itself blocked by a strict CSP.
z.config({jitless:true});
