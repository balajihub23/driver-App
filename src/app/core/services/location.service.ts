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

  autoDetectLocation(): Promise<LocationResult> {
    return new Promise((resolve) => {
      const stored = this.getStoredLocation();
      const defaultResult: LocationResult = stored || {
        address: 'Sector 18, Gurugram',
        latitude: 28.4595,
        longitude: 77.0266
      };

      if (!isPlatformBrowser(this.platformId) || !('geolocation' in navigator)) {
        resolve(defaultResult);
        return;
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
                const formatted = res.results[0].formatted_address;
                const parts = formatted.split(',');
                address = parts.length >= 2 ? `${parts[0].trim()}, ${parts[1].trim()}` : formatted;
              }
            } catch (e) {
              console.warn('Google geocode error:', e);
            }
          }

          if (!address) {
            try {
              const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 3500);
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

      // Two-stage detection: Stage 1 = GPS High Accuracy (5s timeout)
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const res = await reverseGeocode(position.coords.latitude, position.coords.longitude);
          resolve(res);
        },
        (errorStage1) => {
          console.warn('High accuracy GPS error/timeout, trying network fallback:', errorStage1);
          // Stage 2: Cellular/Wi-Fi Low Accuracy (6s timeout)
          navigator.geolocation.getCurrentPosition(
            async (pos2) => {
              const res = await reverseGeocode(pos2.coords.latitude, pos2.coords.longitude);
              resolve(res);
            },
            (errorStage2) => {
              console.warn('Network location also failed:', errorStage2);
              // Location is turned off on device or denied
              resolve({
                address: stored?.address || 'Location Off',
                latitude: stored?.latitude || 0,
                longitude: stored?.longitude || 0,
                isOff: true
              });
            },
            { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
          );
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
      );
    });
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
