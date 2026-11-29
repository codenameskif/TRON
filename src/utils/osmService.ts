export interface OsmPlaceResult {
  name: string;
  address?: string;
  lat: number;
  lng: number;
}

export interface OsmRouteResult {
  coords: [number, number][];
  distanceMeters: number;
  durationMillis: number;
  source: 'ors' | 'osrm';
}

export async function searchOsmPlaces(
  query: string,
  lat: number,
  lon: number,
  orsApiKey?: string
): Promise<OsmPlaceResult[]> {
  const q = query.trim();
  if (!q) return [];

  const key = (orsApiKey ?? '').trim();
  if (key) {
    try {
      const url = new URL('https://api.openrouteservice.org/geocode/search');
      url.searchParams.set('api_key', key);
      url.searchParams.set('text', q);
      url.searchParams.set('focus.point.lat', String(lat));
      url.searchParams.set('focus.point.lon', String(lon));
      url.searchParams.set('lang', 'ru');
      url.searchParams.set('size', '6');

      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = (await res.json()) as {
          features?: Array<{
            geometry?: { coordinates?: [number, number] };
            properties?: { name?: string; label?: string; street?: string; locality?: string };
          }>;
        };
        const items: OsmPlaceResult[] = [];
        for (const f of data.features || []) {
          const coords = f.geometry?.coordinates;
          if (!coords || coords.length < 2) continue;
          const [lng, plat] = coords;
          const p = f.properties;
          items.push({
            name: p?.name || p?.label || q,
            address: p?.label || [p?.street, p?.locality].filter(Boolean).join(', ') || undefined,
            lat: plat,
            lng,
          });
        }
        if (items.length > 0) return items;
      }
    } catch {
      // fall through to Nominatim
    }
  }

  // Fast proximity-aware search via Komoot Photon (no API key required)
  try {
    const photonUrl = new URL('https://photon.komoot.io/api/');
    photonUrl.searchParams.set('q', q);
    photonUrl.searchParams.set('lat', lat.toFixed(3));
    photonUrl.searchParams.set('lon', lon.toFixed(3));
    photonUrl.searchParams.set('limit', '6');

    const res = await fetch(photonUrl.toString(), { signal: AbortSignal.timeout(7000) });
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            housenumber?: string;
            city?: string;
            town?: string;
            village?: string;
            country?: string;
          };
        }>;
      };
      const items: OsmPlaceResult[] = [];
      for (const f of data.features || []) {
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const [plng, plat] = coords;
        if (!Number.isFinite(plat) || !Number.isFinite(plng)) continue;
        const p = f.properties;
        const streetLine = [p?.street, p?.housenumber].filter(Boolean).join(' ');
        const locality = p?.city || p?.town || p?.village;
        const address = [streetLine, locality, p?.country].filter(Boolean).join(', ') || undefined;
        items.push({
          name: p?.name || streetLine || locality || q,
          address,
          lat: plat,
          lng: plng,
        });
      }
      if (items.length > 0) return items;
    }
  } catch {
    // fall through to Nominatim
  }

  try {
    const nomUrl = new URL('https://nominatim.openstreetmap.org/search');
    nomUrl.searchParams.set('format', 'jsonv2');
    nomUrl.searchParams.set('accept-language', 'ru');
    nomUrl.searchParams.set('limit', '6');
    nomUrl.searchParams.set('q', q);

    const res = await fetch(nomUrl.toString(), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      display_name?: string;
      name?: string;
      lat?: string;
      lon?: string;
    }>;
    const out: OsmPlaceResult[] = [];
    for (const r of rows) {
      const plat = Number(r.lat);
      const plng = Number(r.lon);
      if (!Number.isFinite(plat) || !Number.isFinite(plng)) continue;
      const parts = (r.display_name || '').split(',').map((s) => s.trim());
      out.push({
        name: r.name || parts[0] || q,
        address: r.display_name || undefined,
        lat: plat,
        lng: plng,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function computeOsmRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  orsApiKey?: string
): Promise<OsmRouteResult | null> {
  const key = (orsApiKey ?? '').trim();
  if (key) {
    try {
      const res = await fetch('https://api.openrouteservice.org/v2/directions/driving-car/geojson', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: key,
        },
        body: JSON.stringify({
          coordinates: [
            [originLng, originLat],
            [destLng, destLat],
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          features?: Array<{
            geometry?: { coordinates?: [number, number][] };
            properties?: { summary?: { distance?: number; duration?: number } };
          }>;
        };
        const feat = data.features?.[0];
        const rawCoords = feat?.geometry?.coordinates;
        if (rawCoords && rawCoords.length > 1) {
          return {
            coords: rawCoords.map(([lng, lat]) => [lat, lng]),
            distanceMeters: feat?.properties?.summary?.distance ?? 0,
            durationMillis: (feat?.properties?.summary?.duration ?? 0) * 1000,
            source: 'ors',
          };
        }
      }
    } catch {
      // fall through to OSRM
    }
  }

  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson`;
    const res = await fetch(osrmUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
      }>;
    };
    const route = data.routes?.[0];
    const rawCoords = route?.geometry?.coordinates;
    if (!rawCoords || rawCoords.length < 2) return null;
    return {
      coords: rawCoords.map(([lng, lat]) => [lat, lng]),
      distanceMeters: route.distance ?? 0,
      durationMillis: (route.duration ?? 0) * 1000,
      source: 'osrm',
    };
  } catch {
    return null;
  }
}
