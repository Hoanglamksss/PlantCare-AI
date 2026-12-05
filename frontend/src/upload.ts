import { fitUploadPhotos } from './photo';
export async function upload(path: string, method: string, headers: Headers, form: FormData, signal?: AbortSignal) {
  const entries = [...form.entries()];
  const files = entries.flatMap(([, value]) => value instanceof File ? [value] : []);
  const photos = await fitUploadPhotos(files);
  const body = new FormData();
  let index = 0;
  for (const [key, value] of entries) body.append(key, value instanceof File ? photos[index++] : value);
  signal?.throwIfAborted();
  return new Promise<Response>((resolve, reject) => {
    const id = crypto.randomUUID(),
      xhr = new XMLHttpRequest();
    const update = (value: number | null) => window.dispatchEvent(new CustomEvent('photo-progress', {
      detail: {
        id,
        value
      }
    }));
    const abort = () => xhr.abort();
    xhr.open(method, path);
    headers.forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) update(Math.round(100 * e.loaded / e.total));
    };
    xhr.onload = () => {
      const result = new Headers();
      for (const h of ['Retry-After', 'Content-Type']) {
        const v = xhr.getResponseHeader(h);
        if (v) result.set(h, v);
      }
      resolve(new Response(xhr.status === 204 ? null : xhr.responseText, {
        status: xhr.status,
        headers: result
      }));
    };
    xhr.onerror = () => reject(new Error('upload_failed'));
    xhr.onabort = () => reject(new DOMException('Đã hủy', 'AbortError'));
    xhr.onloadend = () => {
      signal?.removeEventListener('abort', abort);
      update(null);
    };
    signal?.addEventListener('abort', abort, {
      once: true
    });
    update(0);
    xhr.send(body);
  });
}
