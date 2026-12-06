type PhotoServices = {
  read: (path: string, signal: AbortSignal) => Promise<Blob>;
  createUrl: (blob: Blob) => string;
  revokeUrl: (url: string) => void;
};

export function protectedPhotoPath(url: string) {
  if (!url.startsWith('/api/v1/')) throw new Error('Đường dẫn ảnh không hợp lệ.');
  const base = 'https://plantcare.invalid';
  const parsed = new URL(url, base);
  if (parsed.origin !== base || !parsed.pathname.startsWith('/api/v1/')) {
    throw new Error('Đường dẫn ảnh không hợp lệ.');
  }
  return parsed.pathname.slice('/api/v1'.length) + parsed.search;
}

// A protected URL is fetched with the API's Bearer-token flow. Only the local
// object URL is handed to <img>; disposing a view aborts work and releases it.
export function loadProtectedPhoto(
  url: string,
  services: PhotoServices,
  loaded: (src: string) => void,
  failed: (error: unknown) => void,
) {
  const controller = new AbortController();
  let active = true;
  let objectUrl = '';
  const finished = (async () => {
    try {
      const blob = await services.read(protectedPhotoPath(url), controller.signal);
      if (!active || controller.signal.aborted) return;
      if (!blob.type.startsWith('image/')) throw new Error('Máy chủ không trả về ảnh hợp lệ.');
      objectUrl = services.createUrl(blob);
      loaded(objectUrl);
    } catch (error) {
      if (active && !controller.signal.aborted) failed(error);
    }
  })();
  return {
    finished,
    dispose() {
      active = false;
      controller.abort();
      if (objectUrl) {
        services.revokeUrl(objectUrl);
        objectUrl = '';
      }
    },
  };
}
