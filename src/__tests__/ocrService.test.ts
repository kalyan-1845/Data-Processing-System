import { describe, it, expect } from 'vitest';
import { cleanExtractedText, computeTargetDimensions } from '../services/ocrService';

describe('computeTargetDimensions', () => {
  it('upscales small images up to 2.5x for sharper OCR', () => {
    const result = computeTargetDimensions(400, 200);
    expect(result.width).toBe(1000);
    expect(result.height).toBe(500);
  });

  it('upscales medium-small screenshots to target 1400px long side', () => {
    const result = computeTargetDimensions(1000, 500);
    expect(result.width).toBe(1400);
    expect(result.height).toBe(700);
  });

  it('keeps optimal-sized images unchanged', () => {
    const result = computeTargetDimensions(1800, 1200);
    expect(result.width).toBe(1800);
    expect(result.height).toBe(1200);
  });

  it('downscales huge images to 2400px max long side', () => {
    const result = computeTargetDimensions(4800, 2400);
    expect(result.width).toBe(2400);
    expect(result.height).toBe(1200);
  });
});

describe('cleanExtractedText', () => {
  it('removes stray UI/math artifact lines and normalizes spacing', () => {
    const raw = 'Hello   world\r\n| ~ = +\r\n*\r\nThis is   a clean\n\n\n\nsentence.';
    expect(cleanExtractedText(raw)).toBe('Hello world\nThis is a clean\n\nsentence.');
  });

  it('rejoins hyphenated line breaks', () => {
    const raw = 'Docu-\nment extraction works cleanly.';
    expect(cleanExtractedText(raw)).toBe('Document extraction works cleanly.');
  });

  it('filters low-confidence symbol noise when line/word data is provided', () => {
    const cleaned = cleanExtractedText('fallback', [
      {
        text: 'Invoice #1042 |',
        confidence: 88,
        words: [
          { text: 'Invoice', confidence: 95 },
          { text: '#1042', confidence: 90 },
          { text: '|', confidence: 30 },
        ],
      },
      {
        text: '+ = ~',
        confidence: 20,
        words: [
          { text: '+', confidence: 20 },
          { text: '=', confidence: 25 },
          { text: '~', confidence: 18 },
        ],
      },
    ]);
    expect(cleaned).toBe('Invoice #1042');
  });
});
