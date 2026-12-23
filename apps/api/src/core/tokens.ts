/** Injection tokens. Services are plain classes, so they are wired explicitly in `core.module.ts`. */
export const ENV = Symbol('ENV');
export const DATABASE = Symbol('DATABASE');
export const REDIS = Symbol('REDIS');
