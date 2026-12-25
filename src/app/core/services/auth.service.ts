import { BookingAlertsService } from './booking-alerts.service';
import { Injectable, inject, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private alerts = inject(BookingAlertsService);
  private http = inject(HttpClient);
  private platformId = inject(PLATFORM_ID);
  private readonly baseUrl = environment.serverApi;
  private readonly appKey = environment.mobileAppKey;

  currentUser = signal<any>(null);
  isLoggedIn = signal<boolean>(false);

  constructor() {
    this.checkSession();
  }

  private checkSession(): void {
    if (isPlatformBrowser(this.platformId)) {
      migrateStoredLocation();
      // Vehicle lists come from the API. Retire the old write-only copies.
      for (const key of ['rentron_driver_vehicles', 'rentron_shared_vehicles',
        'admin_vehicles_list', 'driver_vehicle_completed', 'userRole']) {
        localStorage.removeItem(key);
      }
      const token = localStorage.getItem('accessToken');
      const userRaw = localStorage.getItem('userData');
      if (token && userRaw) {
        try {
          const userObj = JSON.parse(userRaw);
          this.currentUser.set(userObj);
          this.isLoggedIn.set(true);
          this.registerDeviceToken(userObj?.id);
        } catch {
          this.clearSession();
        }
      }
    }
  }

  sendOtp(phone: string, purpose: string = 'LOGIN'): Observable<any> {
    const headers = { 'X-Client-App-Key': this.appKey };
    return this.http.post<any>(`${this.baseUrl}/api/v1/auth/send-otp`, { phone, purpose }, { headers });
  }

  verifyOtp(phone: string, otpCode: string, purpose: string = 'LOGIN'): Observable<any> {
    const headers = { 'X-Client-App-Key': this.appKey };
    return this.http.post<any>(`${this.baseUrl}/api/v1/auth/verify-otp`, { phone, otpCode, purpose }, { headers }).pipe(
      tap(res => {
        if (res.success && res.data) {
          this.setSession(res.data);
        }
      })
    );
  }

  loginWithPhoneOtp(phone: string, otp: string): Observable<any> {
    const headers = { 'X-Client-App-Key': this.appKey };
    const payload = {
      loginType: 'PHONE_OTP',
      phone,
      otp,
      deviceType: 'MOBILE'
    };
    return this.http.post<any>(`${this.baseUrl}/api/v1/auth/login`, payload, { headers }).pipe(
      tap(res => {
        if (res.success && res.data) {
          this.setSession(res.data);
        }
      })
    );
  }

  registerDriverPartner(payload: any): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/v1/partners`, { partnerType: 'DRIVER', ...payload });
  }

  logout(): Observable<any> {
    this.alerts.clear();
    const refreshToken = this.getRefreshToken();
    return this.http.post<any>(`${this.baseUrl}/api/v1/auth/logout`, { refreshToken }).pipe(
      tap({
        next: () => this.clearSession(),
        error: () => this.clearSession()
      })
    );
  }

  private setSession(authData: any): void {
    if (isPlatformBrowser(this.platformId)) {
      localStorage.setItem('accessToken', authData.accessToken);
      localStorage.setItem('refreshToken', authData.refreshToken);
      localStorage.setItem('userData', JSON.stringify(authData.user));
    }
    this.currentUser.set(authData.user);
    this.isLoggedIn.set(true);
    this.registerDeviceToken(authData?.user?.id);
  }

  clearSession(): void {
    this.alerts.clear();
    if (isPlatformBrowser(this.platformId)) {
      localStorage.clear();
    }
    this.currentUser.set(null);
    this.isLoggedIn.set(false);
  }

  getAccessToken(): string | null {
    return isPlatformBrowser(this.platformId) ? localStorage.getItem('accessToken') : null;
  }

  getRefreshToken(): string | null {
    return isPlatformBrowser(this.platformId) ? localStorage.getItem('refreshToken') : null;
  }

  registerDeviceToken(userId?: number): void {
    this.alerts.session(userId);
  }

}
function migrateStoredLocation(): void {
  const keys = ['driver_location_address', 'driver_location_lat', 'driver_location_lng'];
  try {
    const [address, lat, lng] = keys.map(key => localStorage.getItem(key));
    if (!localStorage.getItem('driver_location_data') && address && lat && lng &&
        Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      localStorage.setItem('driver_location_data', JSON.stringify({
        address, latitude: Number(lat), longitude: Number(lng)
      }));
    }
    keys.forEach(key => localStorage.removeItem(key));
  } catch {
    // Leave legacy data intact if storage is unavailable.
  }
}
