import Tesseract from 'tesseract.js';

export interface OcrResult {
  text: string;
  confidence: number;
  words: { text: string; confidence: number }[];
  paragraphs: string[];
}

export interface OcrProgress {
  status: string;
  progress: number;
}

interface WordData {
  text: string;
  confidence: number;
}

interface LineData {
  text: string;
  confidence: number;
  words?: WordData[];
}

const MIN_OCR_LONG_SIDE = 1400;
const MAX_OCR_LONG_SIDE = 2400;
const MAX_UPSCALE_FACTOR = 2.5;
const CANVAS_PADDING = 24;

/** Computes normalized target dimensions for optimal Tesseract text recognition. */
export function computeTargetDimensions(width: number, height: number): { width: number; height: number } {
  const longSide = Math.max(width, height);
  if (longSide <= 0) return { width, height };

  let scale = 1;
  if (longSide < MIN_OCR_LONG_SIDE) {
    scale = Math.min(MAX_UPSCALE_FACTOR, MIN_OCR_LONG_SIDE / longSide);
  } else if (longSide > MAX_OCR_LONG_SIDE) {
    scale = MAX_OCR_LONG_SIDE / longSide;
  }

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Computes the optimal binarization threshold using Otsu's method. */
function computeOtsuThreshold(luminance: Uint8Array): number {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < luminance.length; i++) {
    histogram[luminance[i]]++;
  }

  const total = luminance.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    sum += i * histogram[i];
  }

  let sumBackground = 0;
  let weightBackground = 0;
  let maxVariance = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    weightBackground += histogram[t];
    if (weightBackground === 0) continue;

    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;

    sumBackground += t * histogram[t];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const diff = meanBackground - meanForeground;
    const variance = weightBackground * weightForeground * diff * diff;

    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = t;
    }
  }

  return threshold;
}

/** Returns true when a line contains only stray symbols, borders, or UI artifact noise. */
function isNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;

  // Must contain at least one letter or multi-digit number from any script
  const hasReadableChars = /[\p{L}\p{N}]/u.test(trimmed);
  if (!hasReadableChars) return true;

  // Drop isolated single-character symbol/punctuation/artifact lines (keep single digits only if part of text)
  if (trimmed.length === 1 && !/[\p{L}]/u.test(trimmed)) {
    return true;
  }

  // Drop lines that are mostly math/UI symbol noise with no real words
  const letterCount = (trimmed.match(/\p{L}/gu) || []).length;
  const symbolCount = (trimmed.match(/[|~^=+*<>\\/_°©®™•·]/g) || []).length;
  if (letterCount === 0 && symbolCount >= 2) {
    return true;
  }

  return false;
}

/** Reconstructs and normalizes extracted OCR text, filtering low-confidence artifact tokens. */
export function cleanExtractedText(rawText: string, lines?: LineData[]): string {
  let baseText = rawText;

  if (lines && lines.length > 0) {
    const reconstructedLines = lines
      .map((line) => {
        if (!line.words || line.words.length === 0) {
          return line.text.trim();
        }
        const keptWords = line.words
          .filter((word) => {
            const token = word.text.trim();
            if (!token) return false;
            const hasLetter = /\p{L}/u.test(token);
            // Drop low-confidence non-letter artifacts (stray math/UI symbols)
            if (!hasLetter && word.confidence < 55) return false;
            // Drop ultra-low-confidence single-character noise
            if (token.length === 1 && !hasLetter && word.confidence < 70) return false;
            return word.confidence >= 25;
          })
          .map((word) => word.text.trim());

        return keptWords.join(' ').trim();
      })
      .filter((line) => !isNoiseLine(line));

    if (reconstructedLines.length > 0) {
      baseText = reconstructedLines.join('\n');
    }
  }

  return baseText
    .replace(/\r\n?/g, '\n')
    // Rejoin words broken by end-of-line hyphenation
    .replace(/([a-zA-Z])-\n([a-zA-Z])/g, '$1$2')
    .split('\n')
    .map((line) =>
      line
        // Strip stray leading/trailing box/pipe artifacts from UI screenshots
        .replace(/^\s*[|~_]+\s+|\s+[|~_]+\s*$/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
    )
    .filter((line, idx, arr) => {
      if (line === '') {
        // Keep at most one blank line between paragraphs
        return idx > 0 && arr[idx - 1] !== '';
      }
      return !isNoiseLine(line);
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Preprocesses an image for sharper OCR: smart scaling, dark-mode inversion,
 * Otsu contrast normalization, and border padding.
 */
export function preprocessImageForOcr(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const { width, height } = computeTargetDimensions(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = width + CANVAS_PADDING * 2;
        canvas.height = height + CANVAS_PADDING * 2;

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          reject(new Error('Failed to get canvas context'));
          return;
        }

        // Fill white padding margin so edge characters are never clipped
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, CANVAS_PADDING, CANVAS_PADDING, width, height);

        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imageData.data;
        const pixelCount = data.length / 4;
        const luminance = new Uint8Array(pixelCount);

        let luminanceSum = 0;
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
          luminance[p] = gray;
          luminanceSum += gray;
        }

        // Invert dark-mode images so text is dark-on-light (optimal for Tesseract)
        const meanLuminance = luminanceSum / pixelCount;
        if (meanLuminance < 115) {
          for (let p = 0; p < pixelCount; p++) {
            luminance[p] = 255 - luminance[p];
          }
        }

        const threshold = computeOtsuThreshold(luminance);
        const softMargin = 28;

        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          const val = luminance[p];
          let enhanced: number;
          if (val < threshold - softMargin) {
            enhanced = 0;
          } else if (val > threshold + softMargin) {
            enhanced = 255;
          } else {
            // Smooth transition preserves anti-aliased character edges
            enhanced = Math.round(((val - (threshold - softMargin)) / (softMargin * 2)) * 255);
          }
          data[i] = enhanced;
          data[i + 1] = enhanced;
          data[i + 2] = enhanced;
          data[i + 3] = 255;
        }

        ctx.putImageData(imageData, 0, 0);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Failed to preprocess image'));
            }
          },
          'image/png'
        );
      } catch (err) {
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load image for preprocessing'));
    };

    img.src = objectUrl;
  });
}

/** Performs smart client-side OCR on an image file with preprocessing and text cleanup. */
export async function performOcr(
  file: File,
  language: string = 'eng',
  onProgress?: (progress: OcrProgress) => void
): Promise<OcrResult> {
  try {
    onProgress?.({ status: 'Optimizing image for text extraction...', progress: 5 });

    let ocrInput: File | Blob = file;
    try {
      ocrInput = await preprocessImageForOcr(file);
    } catch {
      // Fallback gracefully to original file if canvas preprocessing is unavailable
      ocrInput = file;
    }

    onProgress?.({ status: 'Loading OCR engine...', progress: 10 });

    const result = await Tesseract.recognize(ocrInput, language, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract/tesseract-core-simd.wasm.js',
      langPath: '/tesseract',
      logger: (m) => {
        if (m.status && m.progress !== undefined) {
          let statusText = m.status;
          if (m.status === 'loading tesseract core') statusText = 'Loading OCR engine...';
          else if (m.status === 'initializing tesseract') statusText = 'Initializing...';
          else if (m.status === 'loading language traineddata') statusText = 'Loading language data...';
          else if (m.status === 'initializing api') statusText = 'Preparing...';
          else if (m.status === 'recognizing text') statusText = 'Recognizing text...';

          onProgress?.({
            status: statusText,
            progress: Math.round(m.progress * 100),
          });
        }
      },
    });

    const pageData = result.data as Tesseract.Page & { words?: WordData[]; lines?: LineData[] };
    const words =
      pageData.words?.map((word: WordData) => ({
        text: word.text,
        confidence: word.confidence,
      })) || [];

    const cleanedText = cleanExtractedText(result.data.text || '', pageData.lines);
    const confidence = result.data.confidence;

    const paragraphs = cleanedText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    return {
      text: cleanedText || 'No readable text found in image. Try a clearer image or different language.',
      confidence,
      words,
      paragraphs,
    };
  } catch (error) {
    console.error('OCR error:', error);
    throw new Error('OCR processing failed. Please try again with a different image.');
  }
}

/** Performs OCR sequentially on multiple image files. */
export async function performBatchOcr(
  files: File[],
  language: string = 'eng',
  onProgress?: (fileIndex: number, progress: OcrProgress) => void
): Promise<OcrResult[]> {
  const results: OcrResult[] = [];

  for (let i = 0; i < files.length; i++) {
    const result = await performOcr(files[i], language, (progress) => {
      onProgress?.(i, progress);
    });
    results.push(result);
  }

  return results;
}

// Available languages for OCR
export const OCR_LANGUAGES = [
  { code: 'eng', name: 'English' },
  { code: 'spa', name: 'Spanish' },
  { code: 'fra', name: 'French' },
  { code: 'deu', name: 'German' },
  { code: 'ita', name: 'Italian' },
  { code: 'por', name: 'Portuguese' },
  { code: 'rus', name: 'Russian' },
  { code: 'jpn', name: 'Japanese' },
  { code: 'chi_sim', name: 'Chinese (Simplified)' },
  { code: 'chi_tra', name: 'Chinese (Traditional)' },
  { code: 'kor', name: 'Korean' },
  { code: 'ara', name: 'Arabic' },
  { code: 'hin', name: 'Hindi' },
];
