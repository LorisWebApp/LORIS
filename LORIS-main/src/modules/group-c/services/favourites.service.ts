const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api').replace(/\/$/, '');

/** Favourite changes use the same secure HttpOnly session as the rest of the app. */
export async function setFavourite(materialId: string, isFavourite: boolean): Promise<void> {
  const id = materialId.trim();
  if (!id) throw new Error('A valid material ID is required.');
  const response = await fetch(`${API_BASE}/user/favourites`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ materialId: id, favourite: isFavourite }),
  });
  if (response.ok) return;
  let message = 'Could not update your favourites.';
  try {
    const body = await response.json();
    if (typeof body.error === 'string') message = body.error;
  } catch { /* use fallback */ }
  throw new Error(message);
}

export async function listFavouriteIds(): Promise<string[]> {
  const response = await fetch(`${API_BASE}/user/favourites`, { credentials: 'include' });
  if (!response.ok) {
    let message = 'Could not load your favourites.';
    try {
      const body = await response.json();
      if (typeof body.error === 'string') message = body.error;
    } catch { /* use fallback */ }
    throw new Error(message);
  }
  const body = await response.json() as { ids?: unknown };
  return Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : [];
}
