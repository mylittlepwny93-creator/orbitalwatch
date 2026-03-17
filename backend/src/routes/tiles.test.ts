import { describe, expect, it } from 'vitest';
import { providers } from '../lib/providers.js';

describe('providers', () => {
  it('builds NASA GIBS tile URL', () => {
    expect(providers.gibs('Layer', '2026-03-16', '1', '2', '3')).toContain('/Layer/default/2026-03-16/GoogleMapsCompatible_Level9/1/3/2.jpg');
  });
});
