import type { ChatImage } from './chat-api';

const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maximumOriginalBytes = 3_700_000;
const maximumBase64Characters = 5_000_000;

export function chatPhotoError(file: File, maxOriginalBytes = maximumOriginalBytes) {
  if (!acceptedTypes.has(file.type)) return 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.';
  if (!file.size) return 'Ảnh không có dữ liệu. Hãy chọn ảnh khác.';
  if (file.size > maxOriginalBytes) return `Ảnh gốc phải nhỏ hơn ${(maxOriginalBytes / 1_000_000).toLocaleString('vi-VN')} MB.`;
  return '';
}

export async function prepareChatPhoto(file: File, maxOriginalBytes = maximumOriginalBytes): Promise<ChatImage> {
  const issue = chatPhotoError(file, maxOriginalBytes);
  if (issue) throw new Error(issue);

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Không đọc được ảnh. Hãy chọn ảnh JPEG, PNG hoặc WebP khác.');
  }

  let blob: Blob;
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Trình duyệt không thể xử lý ảnh này.');
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const converted = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!converted) throw new Error('Không nén được ảnh. Hãy thử ảnh khác.');
    blob = converted;
  } finally {
    bitmap.close();
  }
  if (blob.size > maximumOriginalBytes) throw new Error('Ảnh vẫn quá lớn sau khi nén. Hãy chọn ảnh nhỏ hơn.');

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được ảnh đã nén.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Không chuyển được ảnh sang định dạng gửi đi.'));
    reader.readAsDataURL(blob);
  });
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('Không chuyển được ảnh sang định dạng gửi đi.');
  const data = dataUrl.slice(comma + 1);
  if (data.length > maximumBase64Characters) throw new Error('Ảnh vượt giới hạn gửi. Hãy chọn ảnh nhỏ hơn.');
  return { mimeType: 'image/jpeg', data };
}
