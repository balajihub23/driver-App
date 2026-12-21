import { BookingAlertsService } from '../../core/services/booking-alerts.service';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { Component, OnInit, inject, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { Subscription, interval } from 'rxjs';
import { DriverHeaderComponent } from '../../shared/components/driver-header/driver-header.component';
import { BottomNavigationComponent } from '../../shared/components/bottom-navigation/bottom-navigation.component';
import { BookingOfferModalComponent } from '../../shared/components/booking-offer-modal/booking-offer-modal.component';
import { NavigationModalComponent } from '../../shared/components/navigation-modal/navigation-modal.component';
import { DriverService } from '../../core/services/driver.service';
import { BookingService } from '../../core/services/booking.service';
import { LocationService } from '../../core/services/location.service';
import { WebSocketService, JobOfferEvent, LifecycleSocketEvent } from '../../core/services/websocket.service';
import { NotificationService } from '../../core/services/notification.service';
import { AuthService } from '../../core/services/auth.service';
import { PaymentService } from '../../core/services/payment.service';
import { LogoutModalComponent } from '../../shared/components/logout-modal/logout-modal.component';
import { VerificationModalComponent } from '../../shared/components/verification-modal/verification-modal.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    DriverHeaderComponent,
    BottomNavigationComponent,
    BookingOfferModalComponent,
    NavigationModalComponent,
    LogoutModalComponent,
    VerificationModalComponent
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit, OnDestroy {
  alerts = inject(BookingAlertsService);
  driverService = inject(DriverService);
  bookingService = inject(BookingService);
  locationService = inject(LocationService);
  webSocketService = inject(WebSocketService);
  notificationService = inject(NotificationService);
  authService = inject(AuthService);
  paymentService = inject(PaymentService);
  router = inject(Router);
  http = inject(HttpClient);

  hasCompletedVehicleDetails: boolean = true;
  showVerificationModal: boolean = false;
  supportPhone: string = '+91 98765 43210';
  supportEmail: string = 'support@rentron.in';

  goToVehicleRcUpload(event?: Event): void {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
    }
    this.router.navigate(['/profile'], { queryParams: { tab: 'vehicles', action: 'upload_rc' } });
  }

  openVerificationPendingModal(): void {
    this.showVerificationModal = true;
  }

  closeVerificationModal(): void {
    this.showVerificationModal = false;
  }

  showLogoutModal: boolean = false;

  onLogout(): void {
    this.showLogoutModal = true;
  }

  cancelLogout(): void {
    this.showLogoutModal = false;
  }

  confirmLogout(): void {
    this.showLogoutModal = false;
    this.locationService.stopTracking();
    this.webSocketService.disconnectWebSocket();
    this.authService.logout().subscribe({
      next: () => this.router.navigate(['/auth']),
      error: () => {
        this.authService.clearSession();
        this.router.navigate(['/auth']);
      }
    });
  }

  driverProfile: any = null;
  earningsSummary: any = null;
  currentLocation: string = 'Auto-detecting...';
  isOnline: boolean = typeof window !== 'undefined' && localStorage.getItem('driver_is_online') === 'true';
  selectedService: 'ALL' | 'CAB' | 'BIKE' | 'EQUIPMENT' = 'EQUIPMENT';

  isApproved: boolean = false;
  isPendingVerification: boolean = false;
  isLocationOff: boolean = false;
  isDetectingLocation: boolean = false;
  private userHasToggled: boolean = false;
  private locationCheckInterval: any = null;

  recentJobs: any[] = [];
  activeJob: any = null;

  showIncomingOffer: boolean = false;
  incomingOfferData: any = null;
  showNavModal: boolean = false;
  private pollOffersSub?: Subscription;

  private getDismissedOfferBookingIds(): Set<number> {
    try {
      const raw = sessionStorage.getItem('rentron_dismissed_offers');
      if (raw) {
        return new Set<number>(JSON.parse(raw));
      }
    } catch {}
    return new Set<number>();
  }

  private isOfferDismissed(bookingId: number): boolean {
    return this.getDismissedOfferBookingIds().has(bookingId);
  }

  private addDismissedOffer(bookingId: number): void {
    try {
      const set = this.getDismissedOfferBookingIds();
      set.add(bookingId);
      sessionStorage.setItem('rentron_dismissed_offers', JSON.stringify(Array.from(set)));
    } catch {}
  }

  private wsSubscription?: Subscription;
  private lifecycleSubscription?: Subscription;

  ngOnInit(): void {
    this.detectCurrentLocation();
    this.loadProfile();
    this.checkVehicleStatus();
    this.loadEarnings();
    this.loadJobs();
    this.initWebSocketOffers();
    this.loadSupportSettings();
  }

  loadSupportSettings(): void {
    this.paymentService.getBookingSettings().subscribe({
      next: (res) => {
        if (res?.data?.supportPhone) this.supportPhone = res.data.supportPhone;
        if (res?.data?.supportEmail) this.supportEmail = res.data.supportEmail;
      },
      error: () => {}
    });
  }

  detectCurrentLocation(): Promise<any> {
    const stored = this.locationService.getStoredLocation();
    if (stored?.address) {
      this.currentLocation = stored.address;
    }
    this.isDetectingLocation = true;
    return this.locationService.autoDetectLocation().then(res => {
      this.isDetectingLocation = false;
      if (res && res.isOff) {
        this.isLocationOff = true;
        this.currentLocation = 'Turn on Location';
        this.startLocationPolling();
      } else if (res && res.address) {
        this.isLocationOff = false;
        this.currentLocation = res.address;
        this.stopLocationPolling();
      } else {
        this.isLocationOff = false;
        this.currentLocation = 'Detecting Location...';
        this.stopLocationPolling();
      }
      return res;
    }).catch(() => {
      this.isDetectingLocation = false;
      this.currentLocation = this.driverProfile?.city || 'Detecting Location...';
      this.startLocationPolling();
      return null;
    });
  }

  startLocationPolling(): void {
    if (this.locationCheckInterval) return;
    this.locationCheckInterval = setInterval(() => {
      this.locationService.autoDetectLocation().then(res => {
        if (res && !res.isOff && res.latitude && res.longitude) {
          this.isLocationOff = false;
          this.currentLocation = res.address || this.driverProfile?.city || 'Nearby Location';
          this.stopLocationPolling();
        }
      });
    }, 8000);
  }

  stopLocationPolling(): void {
    if (this.locationCheckInterval) {
      clearInterval(this.locationCheckInterval);
      this.locationCheckInterval = null;
    }
  }

  retryLocation(): void {
    const cordova = (window as any)?.cordova;
    if (cordova?.plugins?.diagnostic?.switchToLocationSettings) {
      cordova.plugins.diagnostic.switchToLocationSettings();
    } else if (cordova?.plugins?.settings?.open) {
      cordova.plugins.settings.open('location');
    }
    this.currentLocation = 'Detecting GPS...';
    this.detectCurrentLocation();
  }

  onLocationHeaderClick(): void {
    this.retryLocation();
  }

  loadProfile(): void {
    this.driverService.getProfile().subscribe({
      next: (res) => {
        const profile = (res && res.success && res.data) ? res.data : (res && res.phone ? res : null);
        if (profile) {
          this.driverProfile = profile;
          if (profile.city && (this.currentLocation === 'Auto-detecting...' || !this.currentLocation)) {
            this.currentLocation = profile.city;
          }
          const status = (profile.status || '').toUpperCase();
          this.isPendingVerification = (status === 'PENDING_VERIFICATION' || status === 'DRAFT');
          this.isApproved = !this.isPendingVerification && status !== 'SUSPENDED' && status !== 'REJECTED';
          if (!this.userHasToggled) {
            this.isOnline = profile.isOnline ?? profile.online ?? (profile.availabilityStatus === 'ONLINE');
            localStorage.setItem('driver_is_online', String(this.isOnline));
          }

          // Register device push token with backend
          if (profile.userId) {
            this.authService.registerDeviceToken(profile.userId);
          }

          // Always connect WebSocket with driver credentials
          this.webSocketService.connectWebSocket(this.driverProfile.userId, this.driverProfile.id);

          if (this.isOnline && this.isApproved) {
            this.startLiveLocationTracking();
            this.startOfferPolling();
          }
          this.checkVehicleStatus();
        } else {
          this.driverProfile = null;
          this.isApproved = false;
          this.isPendingVerification = false;
        }
      },
      error: () => {
        this.driverProfile = null;
        this.isApproved = false;
        this.isPendingVerification = false;
      }
    });
  }

  initWebSocketOffers(): void {
    this.wsSubscription = this.webSocketService.jobOffer$.subscribe((offer: JobOfferEvent) => {
      console.log('Incoming real-time WebSocket job offer received:', offer);
      if (this.isOnline && offer && !this.isOfferDismissed(Number(offer.bookingId))) {
        this.incomingOfferData = offer;
        this.showIncomingOffer = true;
      }
    });

    this.lifecycleSubscription = this.webSocketService.lifecycleEvent$.subscribe((evt: LifecycleSocketEvent) => {
      if (evt.event === 'BOOKING_ALREADY_ASSIGNED' && this.incomingOfferData?.bookingId === evt.bookingId) {
        this.showIncomingOffer = false;
      } else if (evt.status === 'COMPLETED' || evt.status === 'CANCELLED') {
        this.loadJobs();
      }
    });
  }

  loadEarnings(): void {
    this.driverService.getEarningsSummary().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.earningsSummary = res.data;
        } else {
          this.earningsSummary = null;
        }
      },
      error: () => {
        this.earningsSummary = null;
      }
    });
  }

  loadJobs(): void {
    // 1. Fetch active ongoing job
    this.bookingService.getActiveJob().subscribe({
      next: (res) => {
        if (res && res.success && res.data) {
          this.activeJob = res.data;
        } else {
          this.activeJob = null;
        }
      },
      error: () => {
        this.activeJob = null;
      }
    });

    // 2. Fetch driver's job history
    this.bookingService.getMyJobHistory().subscribe({
      next: (res) => {
        if (res && res.success && res.data && res.data.length > 0) {
          this.recentJobs = res.data;
          if (!this.activeJob) {
            const active = res.data.find((j: any) => 
              ['ASSIGNED', 'ACCEPTED', 'DRIVER_ON_THE_WAY', 'ARRIVED', 'STARTED', 'IN_PROGRESS'].includes(j.status)
            );
            if (active) this.activeJob = active;
          }
        } else {
          this.recentJobs = [];
        }
      },
      error: () => {
        this.recentJobs = [];
      }
    });
  }

  startLiveLocationTracking(): void {
    this.locationService.startTracking(15000, (loc) => {
      if (loc && loc.latitude && loc.longitude) {
        this.currentLocation = loc.address || this.currentLocation;
        this.driverService.updateLocation(loc.latitude, loc.longitude).subscribe({
          error: () => {}
        });
      }
    });
  }

  onToggleOnlineStatus(online: boolean): void {
    this.userHasToggled = true;
    if (this.isPendingVerification && online) {
      this.isOnline = false;
      this.showVerificationModal = true;
      return;
    }

    if (online && this.isLocationOff) {
      this.isOnline = false;
      this.retryLocation();
      alert('Please turn on your device GPS / Location before going online.');
      return;
    }

    if (online) {
      this.isOnline = true;
      localStorage.setItem('driver_is_online', 'true');
      this.driverService.toggleOnline(true).subscribe({
        next: (res) => {
          if (res.success) {
            this.isApproved = true;
            this.webSocketService.connectWebSocket(this.driverProfile?.userId, this.driverProfile?.id);
            this.startLiveLocationTracking();
            this.startOfferPolling();
          } else {
            this.isOnline = false;
            localStorage.setItem('driver_is_online', 'false');
            alert(res.message || 'Unable to go online');
          }
        },
        error: (err) => {
          this.isOnline = false;
          localStorage.setItem('driver_is_online', 'false');
          alert(err?.error?.message || 'Driver profile not verified or cannot go online.');
        }
      });
    } else {
      this.isOnline = false;
      localStorage.setItem('driver_is_online', 'false');
      this.stopOfferPolling();
      this.locationService.stopTracking();
      this.showIncomingOffer = false;
      this.driverService.toggleOnline(false).subscribe();
    }
  }

  openNavigationMap(job?: any): void {
    if (job) this.activeJob = job;
    this.showNavModal = true;
  }

  onCallCustomer(phone?: string): void {
    const targetPhone = phone || this.activeJob?.customerPhone || '+919876543210';
    window.location.href = `tel:${targetPhone}`;
  }

  goToJobDetails(jobId?: number): void {
    const id = jobId || this.activeJob?.id;
    if (id) {
      this.router.navigate(['/jobs'], { queryParams: { jobId: id } });
    } else {
      this.router.navigate(['/jobs']);
    }
  }

  startOfferPolling(): void {
    this.stopOfferPolling();
    this.checkPendingOffers();
    this.pollOffersSub = interval(4000).subscribe(() => {
      if (this.isOnline && !this.showIncomingOffer && !this.activeJob) {
        this.checkPendingOffers();
      }
    });
  }

  stopOfferPolling(): void {
    if (this.pollOffersSub) {
      this.pollOffersSub.unsubscribe();
      this.pollOffersSub = undefined;
    }
  }

  checkPendingOffers(): void {
    if (!this.isOnline || this.showIncomingOffer || this.activeJob) return;
    this.bookingService.getMyOffers().subscribe({
      next: (res) => {
        const offers = (res && res.success && Array.isArray(res.data)) ? res.data : (Array.isArray(res) ? res : []);
        if (offers.length > 0 && this.isOnline && !this.showIncomingOffer && !this.activeJob) {
          // No client-side offeredAt staleness check: the backend /me/offers endpoint
          // already expires offers > 60s old using ITS OWN clock. Comparing server
          // timestamps against the device clock drops every offer when clocks differ.
          const validOffer = offers.find((o: any) => {
            if (o.status !== 'OFFERED') return false;
            const bId = Number(o.bookingId);
            if (this.isOfferDismissed(bId)) return false;
            return true;
          });
          if (validOffer) {
            this.incomingOfferData = {
              bookingId: validOffer.bookingId,
              bookingNumber: validOffer.bookingNumber,
              productName: validOffer.productName || validOffer.bookingType || 'Standard Ride',
              pickupLocation: validOffer.pickupAddress || 'Nearby Pickup Location',
              dropLocation: validOffer.bookingType === 'HEAVY_EQUIPMENT' ? undefined : validOffer.destinationAddress,
              distance: validOffer.distanceKm ? `${validOffer.distanceKm} km` : 'Nearby',
              estimatedEarning: validOffer.driverAmount || validOffer.totalAmount || 0,
              totalAmount: validOffer.totalAmount || 0,
              expiresInSeconds: validOffer.expiresInSeconds || 30,
              duration: validOffer.durationHours ? validOffer.durationHours + ' h' : undefined,
              rawPayload: validOffer
            };
            this.alerts.notify('NEW_BOOKING_OFFER', validOffer.bookingId);
            this.showIncomingOffer = true;
          }
        }
      },
      error: () => {}
    });
  }

  onDismissOffer(offer: any): void {
    this.showIncomingOffer = false;
    if (offer?.bookingId) {
      const bId = Number(offer.bookingId);
      this.addDismissedOffer(bId);
      this.bookingService.rejectOffer(bId, 'Dismissed by driver').subscribe({
        next: () => {},
        error: () => {}
      });
    }
  }

  onAcceptOffer(offer: any): void {
    this.showIncomingOffer = false;
    if (offer && offer.bookingId) {
      this.stopOfferPolling();
      this.bookingService.acceptOffer(offer.bookingId).subscribe({
        next: (res) => {
          if (res.success) {
            this.alerts.notify('BOOKING_ASSIGNED', offer.bookingId);
            this.router.navigate(['/jobs'], { queryParams: { jobId: offer.bookingId } });
          } else {
            alert(res.message || 'Offer already assigned to another driver.');
          }
        },
        error: (err) => {
          alert(err?.error?.message || 'Offer expired or already assigned to another driver.');
        }
      });
    }
  }

  onDeclineOffer(offer: any): void {
    this.showIncomingOffer = false;
    if (offer && offer.bookingId) {
      const bId = Number(offer.bookingId);
      this.addDismissedOffer(bId);
      this.bookingService.rejectOffer(bId, offer.declineReason || 'Declined by driver').subscribe({
        next: () => this.alerts.notify('OFFER_DECLINED', bId),
        error: () => {}
      });
    }
  }

  onArrivedFromMap(): void {
    this.showNavModal = false;
    if (this.activeJob?.id) {
      this.router.navigate(['/jobs'], { queryParams: { jobId: this.activeJob.id } });
    }
  }

  checkVehicleStatus(): void {
    if (typeof window !== 'undefined') {
      if (localStorage.getItem('driver_vehicle_completed') === 'true') {
        this.hasCompletedVehicleDetails = true;
      }
    }

    const token = this.authService.getAccessToken();
    const driverId = this.driverProfile?.id;
    const url = token 
      ? `${environment.serverApi}/api/v1/vehicles/me`
      : (driverId ? `${environment.serverApi}/api/v1/vehicles/driver/${driverId}` : null);

    if (!url) {
      this.checkLocalVehicleFallback();
      return;
    }

    this.http.get<any>(url).subscribe({
      next: (res) => {
        const list = res?.data;
        if (Array.isArray(list) && list.length > 0) {
          const hasFilled = list.some((v: any) => v.regNumber && v.regNumber.trim().length > 0 && !v.regNumber.startsWith('TN00TEMP') && !v.regNumber.startsWith('TN-XX-TEMP'));
          this.hasCompletedVehicleDetails = hasFilled;
          if (hasFilled && typeof window !== 'undefined') {
            localStorage.setItem('driver_vehicle_completed', 'true');
          }
        } else if (driverId && !url.includes('/driver/')) {
          this.http.get<any>(`${environment.serverApi}/api/v1/vehicles/driver/${driverId}`).subscribe({
            next: (dRes) => {
              const dList = dRes?.data;
              if (Array.isArray(dList) && dList.length > 0) {
                const hasFilled = dList.some((v: any) => v.regNumber && v.regNumber.trim().length > 0 && !v.regNumber.startsWith('TN00TEMP') && !v.regNumber.startsWith('TN-XX-TEMP'));
                this.hasCompletedVehicleDetails = hasFilled;
                if (hasFilled && typeof window !== 'undefined') {
                  localStorage.setItem('driver_vehicle_completed', 'true');
                }
              } else {
                this.checkLocalVehicleFallback();
              }
            },
            error: () => this.checkLocalVehicleFallback()
          });
        } else {
          this.checkLocalVehicleFallback();
        }
      },
      error: () => this.checkLocalVehicleFallback()
    });
  }

  private checkLocalVehicleFallback(): void {
    if (typeof window !== 'undefined') {
      if (localStorage.getItem('driver_vehicle_completed') === 'true') {
        this.hasCompletedVehicleDetails = true;
        return;
      }
      try {
        const cached = localStorage.getItem('rentron_driver_vehicles') || localStorage.getItem('rentron_shared_vehicles');
        if (cached) {
          const arr = JSON.parse(cached);
          if (Array.isArray(arr) && arr.length > 0) {
            const hasFilled = arr.some((v: any) => v.regNumber && v.regNumber.trim().length > 0 && !v.regNumber.startsWith('TN00TEMP') && !v.regNumber.startsWith('TN-XX-TEMP'));
            this.hasCompletedVehicleDetails = hasFilled;
            if (hasFilled) {
              localStorage.setItem('driver_vehicle_completed', 'true');
            }
            return;
          }
        }
      } catch (e) {}
    }
    this.hasCompletedVehicleDetails = false;
  }

  ngOnDestroy(): void {
    this.stopLocationPolling();
    if (this.wsSubscription) {
      this.wsSubscription.unsubscribe();
    }
    if (this.lifecycleSubscription) {
      this.lifecycleSubscription.unsubscribe();
    }
    this.locationService.stopTracking();
  }
}
