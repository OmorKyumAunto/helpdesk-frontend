import { useEffect, useState } from "react";
import axios from "axios";

export type WeatherCondition =
  | "clear"
  | "clouds"
  | "rain"
  | "thunder"
  | "snow"
  | "mist";

export type Weather = {
  city: string;
  temp: number;
  description: string;
  humidity: number;
  condition: WeatherCondition;
  isNight: boolean;
};

type State = { loading: boolean; error: string | null; weather: Weather | null };

const conditionFromIcon = (icon: string): WeatherCondition => {
  const c = icon.slice(0, 2);
  if (c === "01") return "clear";
  if (c === "02" || c === "03" || c === "04") return "clouds";
  if (c === "09" || c === "10") return "rain";
  if (c === "11") return "thunder";
  if (c === "13") return "snow";
  return "mist";
};

const API_KEY = "ae6afae4699dca92a0ee23ed7f047038";
const API_URL = "https://api.openweathermap.org/data/2.5/weather";
// Last-resort location so the hero always shows weather.
const DEFAULT_CITY = "Dhaka";

const parse = (data: any): Weather => {
  const w = data?.weather?.[0] || {};
  const icon = String(w.icon || "01d");
  return {
    city: data?.name || "",
    temp: Math.round(data?.main?.temp ?? 0),
    description: w.description || "",
    humidity: data?.main?.humidity ?? 0,
    condition: conditionFromIcon(icon),
    isNight: icon.endsWith("n"),
  };
};

type Place = { lat: number; lon: number };

// The browser asks for the location once, the first time. "Allow this time", a closed question and some browser
// settings are forgotten when the browser closes, and asking again on each visit is a nuisance for a weather line.
const ASKED_KEY = "weather_location_asked";
const PLACE_KEY = "weather_place";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

/** True when the location may be read: already allowed, or never asked in this browser. */
const mayLocate = async () => {
  let permission = "prompt";
  try {
    permission = (await navigator.permissions.query({ name: "geolocation" })).state;
  } catch {
    /* an older browser cannot tell: treat it as "would ask" */
  }
  if (permission === "granted") return true;
  if (permission === "denied") {
    write(PLACE_KEY, ""); // blocked: the saved place goes too
    return false;
  }
  // cannot remember that it asked (storage blocked) = does not ask
  return !read(ASKED_KEY) && write(ASKED_KEY, "1");
};

/** The place from the last time the location was allowed, about 1 km exact. */
const savedPlace = (): Place | null => {
  try {
    const p = JSON.parse(read(PLACE_KEY) || "null");
    return Number.isFinite(p?.lat) && Number.isFinite(p?.lon) ? { lat: p.lat, lon: p.lon } : null;
  } catch {
    return null;
  }
};

/**
 * Current weather, resilient to blocked location.
 *
 * Chain: precise browser geolocation (per-user, if the user allows it; asked
 * once) → the place saved from the last time it was allowed → approximate
 * IP-based location (per-user, no permission prompt) → a default city. Because
 * the live site's users mostly don't grant the location prompt, relying on
 * geolocation alone left the hero blank — the IP fallback fixes that while still
 * using precise coordinates when they're offered. Refreshed every 10 minutes.
 */
export const useWeather = (): State => {
  const [state, setState] = useState<State>({
    loading: true,
    error: null,
    weather: null,
  });

  useEffect(() => {
    let cancelled = false;
    const ok = (data: any) =>
      !cancelled && setState({ loading: false, error: null, weather: parse(data) });

    const byCoords = async (lat: number, lon: number) => {
      const { data } = await axios.get(API_URL, {
        params: { lat, lon, appid: API_KEY, units: "metric" },
      });
      ok(data);
    };
    const byCity = async (q: string) => {
      const { data } = await axios.get(API_URL, {
        params: { q, appid: API_KEY, units: "metric" },
      });
      ok(data);
    };

    // Precise location — resolves null on deny/timeout/no-support (never throws).
    const geolocate = async () => {
      if (!navigator.geolocation || !(await mayLocate())) return null;
      return new Promise<Place | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (p) => {
            const place = { lat: p.coords.latitude, lon: p.coords.longitude };
            write(PLACE_KEY, JSON.stringify({ lat: +place.lat.toFixed(2), lon: +place.lon.toFixed(2) }));
            resolve(place);
          },
          () => resolve(null),
          { timeout: 7000, maximumAge: 10 * 60 * 1000 }
        );
      });
    };

    // Approximate location from IP — no permission needed. Two providers.
    const ipLocate = async (): Promise<Place | null> => {
      try {
        const { data } = await axios.get("https://ipwho.is/", { timeout: 7000 });
        if (data?.success && data.latitude && data.longitude)
          return { lat: Number(data.latitude), lon: Number(data.longitude) };
      } catch {
        /* try next */
      }
      try {
        const { data } = await axios.get("https://get.geojs.io/v1/ip/geo.json", {
          timeout: 7000,
        });
        if (data?.latitude && data?.longitude)
          return { lat: Number(data.latitude), lon: Number(data.longitude) };
      } catch {
        /* fall through */
      }
      return null;
    };

    const run = async () => {
      try {
        const geo = (await geolocate()) || savedPlace();
        if (geo) return await byCoords(geo.lat, geo.lon);
        const ip = await ipLocate();
        if (ip) return await byCoords(ip.lat, ip.lon);
        return await byCity(DEFAULT_CITY);
      } catch {
        try {
          await byCity(DEFAULT_CITY);
        } catch {
          if (!cancelled)
            setState({ loading: false, error: "Unable to fetch weather.", weather: null });
        }
      }
    };

    run();
    const id = setInterval(run, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return state;
};
