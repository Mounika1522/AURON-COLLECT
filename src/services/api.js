const API_BASE_URL = import.meta.env.VITE_API_URL;

export async function apiRequest(endpoint, options = {}) {
  const headers = new Headers(options.headers || {});
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  headers.delete("Authorization");
  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    credentials: "include",
    headers,
  });

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(data.message || "API request failed");
    error.status = response.status;
    error.code = data.code;
    throw error;
  }

  return data;
}

export async function apiDownload(endpoint, { includeResponse = false } = {}) {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    credentials: "include",
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.message || "Download failed");
    error.status = response.status;
    throw error;
  }

  const blob = await response.blob();
  return includeResponse ? { blob, headers: response.headers } : blob;
}