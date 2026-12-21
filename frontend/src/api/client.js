// Single API entry point. Keep `request` a module-level function: panels list it in effect deps.
export async function request(path, body, signal) {
  const response = await fetch("/api" + path, body === undefined ? { signal } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(typeof payload?.detail === "string" ? payload.detail : "The API returned HTTP " + response.status + ".");
  }
  return response.json();
}
