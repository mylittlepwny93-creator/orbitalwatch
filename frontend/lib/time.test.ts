import { describe, expect, it } from 'vitest';
import { timelineOptions } from './time';

describe('timelineOptions', () => {
  it('returns recent dates', () => {
    expect(timelineOptions()).toHaveLength(8);
  });
});
