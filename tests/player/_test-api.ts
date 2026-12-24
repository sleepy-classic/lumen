/**
 * Single import point for the test framework.
 * The suite runs with `bun test tests/player`. To move to Vitest later, change this file only.
 */
export { describe, it, test, expect, beforeEach, afterEach, beforeAll, afterAll, mock, spyOn } from 'bun:test';
