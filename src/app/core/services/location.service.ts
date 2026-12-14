import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Observable, of, firstValueFrom } from 'rxjs';
import { map, catchError, take } from 'rxjs/operators';
import { PaymentService } from './payment.service';

export interface LocationResult {
  address: string;
  latitude: number;
  longitude: number;
  timestamp?: number;
  isOff?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class LocationService {
  private http = inject(HttpClient);
  private platformId = inject(PLATFORM_ID);
  private paymentService = inject(PaymentService);

  private cachedMapKey: string = '';

  getMapKey(): Observable<string> {
    if (this.cachedMapKey) {
      return of(this.cachedMapKey);
    }
    return this.paymentService.getBookingSettings().pipe(
      map(res => {
        const key = res?.data?.mapKey || '';
        this.cachedMapKey = key;
        return key;
      }),
      catchError(() => of(''))
    );
  }

  saveLocationToStorage(location: LocationResult): void {
    if (isPlatformBrowser(this.platformId)) {
      const dataWithTime = { ...location, timestamp: Date.now() };
      localStorage.setItem('driver_location_address', location.address);
      localStorage.setItem('driver_location_lat', String(location.latitude));
      localStorage.setItem('driver_location_lng', String(location.longitude));
      localStorage.setItem('driver_location_data', JSON.stringify(dataWithTime));
    }
  }

  getStoredLocation(): LocationResult | null {
    if (isPlatformBrowser(this.platformId)) {
      const raw = localStorage.getItem('driver_location_data');
      if (raw) {
        try {
          return JSON.parse(raw);
        } catch (e) {
          // fallback to individual keys
        }
      }
      const address = localStorage.getItem('driver_location_address');
      const lat = localStorage.getItem('driver_location_lat');
      const lng = localStorage.getItem('driver_location_lng');
      if (address && lat && lng) {
        return { address, latitude: Number(lat), longitude: Number(lng) };
      }
    }
    return null;
  }

  private ensureCordovaReady(): Promise<void> {
    return new Promise((resolve) => {
      if (!isPlatformBrowser(this.platformId) || typeof window === 'undefined') {
        resolve();
        return;
      }
      const win = window as any;
      if (win.cordova) {
        if (win.cordova.isReady) {
          resolve();
          return;
        }
        const timer = setTimeout(() => resolve(), 2000);
        document.addEventListener('deviceready', () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
        return;
      }
      resolve();
    });
  }

  async autoDetectLocation(): Promise<LocationResult> {
    await this.ensureCordovaReady();

    const stored = this.getStoredLocation();
    const defaultResult: LocationResult = stored || {
      address: 'Sector 18, Gurugram',
      latitude: 28.4595,
      longitude: 77.0266
    };

    if (!isPlatformBrowser(this.platformId) || !('geolocation' in navigator)) {
      return defaultResult;
    }

    const reverseGeocode = async (lat: number, lng: number): Promise<LocationResult> => {
      let address = '';
      try {
        let mapKey = '';
        try {
          mapKey = await firstValueFrom(this.getMapKey().pipe(take(1)));
        } catch {}

        if (mapKey) {
          try {
            const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${mapKey}`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3500);
            const res = await fetch(geocodeUrl, { signal: controller.signal }).then(r => r.json());
            clearTimeout(timer);
            if (res.status === 'OK' && res.results && res.results.length > 0) {
              const components: any[] = res.results[0].address_components || [];
              let sublocality2 = '';
              let sublocality1 = '';
              let locality = '';
              for (const comp of components) {
                if (comp.types.includes('sublocality_level_2')) sublocality2 = comp.long_name;
                if (comp.types.includes('sublocality_level_1')) sublocality1 = comp.long_name;
                if (comp.types.includes('locality')) locality = comp.long_name;
              }
              const landmark = sublocality2 || sublocality1 || locality;
              const city = locality || sublocality1;
              if (landmark && city && landmark !== city) {
                address = `${landmark}, ${city}`;
              } else if (landmark) {
                address = landmark;
              } else {
                const parts = res.results[0].formatted_address.split(',');
                address = parts.length >= 2 ? `${parts[0].trim()}, ${parts[1].trim()}` : res.results[0].formatted_address;
              }
            }
          } catch (e) {
            console.warn('Google geocode error:', e);
          }
        }

        // Fast BigDataCloud reverse geocode client API (Free, fast client API, no key required)
        if (!address) {
          try {
            const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3000);
            const bdcRes = await fetch(bdcUrl, { signal: controller.signal }).then(r => r.json());
            clearTimeout(timer);
            if (bdcRes) {
              const sub = bdcRes.locality || bdcRes.city || '';
              const state = bdcRes.principalSubdivision || '';
              if (sub && state) {
                address = `${sub}, ${state}`;
              } else if (sub) {
                address = sub;
              }
            }
          } catch (e) {
            console.warn('BigDataCloud geocode error:', e);
          }
        }

        if (!address) {
          try {
            const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3000);
            const res = await fetch(nominatimUrl, {
              headers: { 'Accept-Language': 'en' },
              signal: controller.signal
            }).then(r => r.json());
            clearTimeout(timer);
            if (res && res.display_name) {
              const parts = res.display_name.split(',');
              address = parts.length >= 2 ? `${parts[0].trim()}, ${parts[1].trim()}` : res.display_name;
            }
          } catch (e) {
            console.warn('Nominatim reverse geocode error:', e);
          }
        }
      } catch (e) {
        console.warn('Reverse geocode error:', e);
      }

      if (!address) {
        address = `Location (${lat.toFixed(3)}, ${lng.toFixed(3)})`;
      }

      const locationRes: LocationResult = {
        address,
        latitude: lat,
        longitude: lng,
        isOff: false
      };

      this.saveLocationToStorage(locationRes);
      return locationRes;
    };

    const getWithWatch = (options: PositionOptions): Promise<GeolocationPosition> => {
      return new Promise((resolvePos, rejectPos) => {
        let finished = false;
        let watchId: number | null = null;

        const cleanup = () => {
          finished = true;
          if (watchId !== null) {
            try { navigator.geolocation.clearWatch(watchId); } catch (_) {}
            watchId = null;
          }
        };

        const timer = setTimeout(() => {
          if (!finished) {
            cleanup();
            rejectPos(new Error('Geolocation timeout'));
          }
        }, (options.timeout || 15000) + 1000);

        // 1. Try getCurrentPosition
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!finished && pos && pos.coords) {
              clearTimeout(timer);
              cleanup();
              resolvePos(pos);
            }
          },
          (err) => {
            console.warn('getCurrentPosition error in driver robust geolocation:', err);
          },
          options
        );

        // 2. Concurrently watchPosition to grab Android cached or native fix immediately
        try {
          watchId = navigator.geolocation.watchPosition(
            (pos) => {
              if (!finished && pos && pos.coords && (pos.coords.latitude !== 0 || pos.coords.longitude !== 0)) {
                clearTimeout(timer);
                cleanup();
                resolvePos(pos);
              }
            },
            (err) => {
              console.warn('watchPosition error in driver robust geolocation:', err);
            },
            options
          );
        } catch (e) {
          console.warn('Unable to register watchPosition:', e);
        }
      });
    };

    let pos: GeolocationPosition | null = null;
    let lastErr: any = null;

    // Stage 1: GPS High Accuracy with 10-min cache to allow instant response if recently fixed
    try {
      pos = await getWithWatch({ enableHighAccuracy: true, timeout: 15000, maximumAge: 600000 });
    } catch (e1: any) {
      lastErr = e1;
      console.warn('High accuracy GPS attempt 1 failed:', e1);
    }

    // Stage 2: Cellular/Wi-Fi or extended GPS fallback (only if not permission denied)
    if (!pos && (!lastErr || lastErr.code !== 1)) {
      try {
        pos = await getWithWatch({ enableHighAccuracy: false, timeout: 12000, maximumAge: 900000 });
      } catch (e2: any) {
        lastErr = e2;
        console.warn('Network location fallback attempt 2 failed:', e2);
      }
    }

    if (pos && pos.coords) {
      return await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
    }

    // Only set isOff to true if the user explicitly denied permission (code 1)
    const isActuallyOff = lastErr && lastErr.code === 1;

    if (isActuallyOff) {
      return {
        address: stored?.address || 'Location Permission Denied',
        latitude: stored?.latitude || 0,
        longitude: stored?.longitude || 0,
        isOff: true
      };
    }

    // If it was just a timeout, do not falsely report Location is Turned Off
    if (stored && stored.latitude && stored.longitude) {
      return {
        ...stored,
        isOff: false
      };
    }

    return {
      address: stored?.address || 'Sector 18, Gurugram',
      latitude: stored?.latitude || 28.4595,
      longitude: stored?.longitude || 77.0266,
      isOff: false
    };
  }

  private trackingInterval: any = null;

  startTracking(intervalMs: number = 15000, onUpdate?: (loc: LocationResult) => void): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.stopTracking();

    this.autoDetectLocation().then(loc => {
      if (onUpdate && loc) onUpdate(loc);
    });

    this.trackingInterval = setInterval(() => {
      this.autoDetectLocation().then(loc => {
        if (onUpdate && loc) onUpdate(loc);
      });
    }, intervalMs);
  }

  stopTracking(): void {
    if (this.trackingInterval) {
      clearInterval(this.trackingInterval);
      this.trackingInterval = null;
    }
  }
}
