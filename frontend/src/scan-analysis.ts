import type { AiScanAnalysis, Plant, Scan } from './api';
import type { ChatImage, PlantScanRequest } from './chat-api';

export function mergeScan(current: Scan | undefined | null, incoming: Scan): Scan {
  return current?.id === incoming.id && current.aiAnalysis && !incoming.aiAnalysis
    ? { ...incoming, aiAnalysis: current.aiAnalysis, aiStatus: 'completed' }
    : incoming;
}

export function scanAiLabel(scan: Scan, analyzing = false, failed = false) {
  if (analyzing) return 'Đang phân tích AI…';
  if (scan.aiAnalysis) return 'Đã có phân tích AI';
  if (failed) return 'Phân tích AI chưa thành công';
  return 'Chưa có phân tích AI';
}

type ScanAnalysisServices = {
  loadPlant: (id: string, signal?: AbortSignal) => Promise<Plant>;
  syncPlant: (plant: Plant) => Promise<void>;
  loadPhoto: (id: string, signal?: AbortSignal) => Promise<Blob>;
  preparePhoto: (photo: File) => Promise<ChatImage>;
  analyze: (input: PlantScanRequest, signal?: AbortSignal) => Promise<AiScanAnalysis>;
  save: (id: string, analysis: AiScanAnalysis, signal?: AbortSignal) => Promise<Scan>;
};

export function withScanAbort<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

// A retry reads the existing private photo and writes only the analysis of that
// same diagnosis. The legacy screening state never counts as an AI result.
export async function analyzeSavedScan(
  scan: Scan,
  services: ScanAnalysisServices,
  options: { original?: File; plants?: readonly Plant[]; signal?: AbortSignal } = {},
): Promise<Scan> {
  const { signal } = options;
  const check = () => signal?.throwIfAborted();
  async function run() {
    check();
    if (scan.plantId) {
      const plant = options.plants?.find(({ id }) => id === scan.plantId)
        ?? await services.loadPlant(scan.plantId, signal);
      check();
      if (plant.id !== scan.plantId || plant.speciesCode !== scan.speciesCode) {
        throw new Error('Hồ sơ cây không khớp với ảnh đã lưu. Hãy kiểm tra lại hồ sơ cây.');
      }
      await services.syncPlant(plant);
      check();
    }
    let photo = options.original;
    if (!photo) {
      const blob = await services.loadPhoto(scan.id, signal);
      check();
      photo = new File([blob], `scan-${scan.id}.jpg`, { type: blob.type || 'image/jpeg' });
    }
    const image = await services.preparePhoto(photo);
    check();
    const analysis = await services.analyze({
      image,
      speciesCode: scan.speciesCode,
      ...(scan.plantId ? { plantId: scan.plantId } : {}),
    }, signal);
    check();
    const saved = await services.save(scan.id, analysis, signal);
    check();
    if (saved.id !== scan.id || !saved.aiAnalysis) {
      throw new Error('Chưa lưu được kết quả AI. Hãy thử phân tích lại ảnh đã lưu.');
    }
    return saved;
  }
  // Image decoding and auth libraries do not all accept AbortSignal. Stop the
  // visible attempt at the deadline and prevent any later stage from starting.
  return withScanAbort(run(), signal);
}
